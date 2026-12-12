import { decodeText, headerValue } from './headers';
import type { DecodeRejection, GmailMessagePart } from './models';

/** Text parts larger than this are refused before they are read. */
export const MAX_BODY_BYTES = 1_048_576;

// `text/plain; charset="UTF-8"` → its type and charset.
function contentType(part: GmailMessagePart) {
  const value = headerValue(part.headers ?? [], 'Content-Type');
  const params = new Map<string, string>();
  for (const param of (value ?? '').split(';').slice(1)) {
    const at = param.indexOf('=');
    if (at < 0) continue;
    params.set(
      param.slice(0, at).trim().toLowerCase(),
      param
        .slice(at + 1)
        .trim()
        .replace(/^"(.*)"$/, '$1'),
    );
  }
  return {
    mimeType: (part.mimeType ?? value?.split(';')[0] ?? '')
      .trim()
      .toLowerCase(),
    charset: params.get('charset') ?? 'utf-8',
  };
}

function isAttachment(part: GmailMessagePart) {
  const disposition = headerValue(part.headers ?? [], 'Content-Disposition');
  return (
    (part.filename ?? '') !== '' || /^\s*attachment/i.test(disposition ?? '')
  );
}

/** Real messages nest a few levels; deeper is refused, not recursed. */
export const MAX_DEPTH = 32;
const TOO_DEEP = 'too-deep';

// The first inline part of a type, depth first. Attached messages
// (message/rfc822, a forward) are not this message's text.
function find(
  part: GmailMessagePart,
  mimeType: string,
  depth = 0,
): GmailMessagePart | null | typeof TOO_DEEP {
  if (depth > MAX_DEPTH) return TOO_DEEP;
  const type = contentType(part).mimeType;
  if (type.startsWith('message/') || isAttachment(part)) return null;
  if (part.parts?.length) {
    for (const child of part.parts) {
      const found = find(child, mimeType, depth + 1);
      if (found) return found;
    }
    return null;
  }
  return type === mimeType ? part : null;
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  cent: '¢',
  pound: '£',
  times: '×',
  zwnj: '',
  zwj: '',
  shy: '',
};

function decodeEntities(text: string) {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (entity, name: string) => {
      if (name[0] === '#') {
        const code =
          name[1].toLowerCase() === 'x'
            ? parseInt(name.slice(2), 16)
            : parseInt(name.slice(1), 10);
        return code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : entity;
      }
      return NAMED[name.toLowerCase()] ?? entity;
    },
  );
}

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
const BLOCK = new Set([
  'p',
  'div',
  'tr',
  'li',
  'ul',
  'ol',
  'table',
  'tbody',
  'thead',
  'tfoot',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'section',
  'article',
  'header',
  'footer',
  'center',
  'dl',
  'dt',
  'dd',
  'pre',
  'hr',
]);
// Elements whose content is never shown.
const SKIPPED = new Set(['head', 'script', 'style', 'template', 'title']);
const TAG_NAME = /[A-Za-z][A-Za-z0-9-]*/y;

type Tag = {
  name: string;
  isClosing: boolean;
  isSelfClosing: boolean;
  attributes: string;
  end: number;
};

// The tag starting at `<`, its `>` found outside quoted attribute values.
// `end` is -1 when it never closes; null when `<` does not start a tag.
function readTag(html: string, start: number): Tag | null {
  let at = start + 1;
  const isClosing = html[at] === '/';
  if (isClosing) at++;
  TAG_NAME.lastIndex = at;
  const name = TAG_NAME.exec(html);
  if (!name) {
    if (!isClosing && html[at] !== '!' && html[at] !== '?') return null;
    // A declaration or bogus tag: skipped to its `>`.
    const close = html.indexOf('>', at);
    return {
      name: '',
      isClosing,
      isSelfClosing: true,
      attributes: '',
      end: close < 0 ? -1 : close + 1,
    };
  }
  at += name[0].length;
  let quote: string | null = null;
  for (let i = at; i < html.length; i++) {
    const char = html[i];
    if (quote !== null) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      const attributes = html.slice(at, i);
      return {
        name: name[0].toLowerCase(),
        isClosing,
        isSelfClosing: attributes.trimEnd().endsWith('/'),
        attributes,
        end: i + 1,
      };
    }
  }
  return { name: '', isClosing, isSelfClosing: true, attributes: '', end: -1 };
}

function isHidden(attributes: string) {
  const names = attributes.replace(/"[^"]*"|'[^']*'/g, '""');
  if (/(?:^|\s)hidden(?:[\s=/]|$)/i.test(names)) return true;
  const style = /(?:^|\s)style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(
    attributes,
  );
  const css = style ? (style[1] ?? style[2] ?? style[3]) : '';
  return /display\s*:\s*none|visibility\s*:\s*hidden/i.test(css);
}

/**
 * An HTML body as the lines a reader sees, in one pass over the HTML:
 * whitespace collapsed as a browser does, one line per block or `<br>`,
 * table cells joined by a space. Heads, scripts, styles, comments and
 * hidden elements (`hidden`, `display:none`, `visibility:hidden`) are
 * dropped. A tag or comment that never closes ends the text there.
 */
export function htmlToText(html: string) {
  const lower = html.toLowerCase();
  const pieces: string[] = [];
  const open: { name: string; isHidden: boolean }[] = [];
  const openCount = new Map<string, number>();
  let hiddenDepth = 0;
  const emit = (text: string) => {
    if (hiddenDepth === 0) pieces.push(text);
  };
  let at = 0;
  while (at < html.length) {
    const lt = html.indexOf('<', at);
    const textEnd = lt < 0 ? html.length : lt;
    if (textEnd > at) {
      emit(decodeEntities(html.slice(at, textEnd)).replace(/\s+/g, ' '));
    }
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const close = html.indexOf('-->', lt + 4);
      if (close < 0) break;
      at = close + 3;
      continue;
    }
    const tag = readTag(html, lt);
    if (tag === null) {
      emit('<');
      at = lt + 1;
      continue;
    }
    if (tag.end < 0) break;
    at = tag.end;
    if (tag.name === '') continue;
    if (tag.isClosing) {
      if (tag.name === 'td' || tag.name === 'th') emit(' ');
      if (BLOCK.has(tag.name)) emit('\n');
      if ((openCount.get(tag.name) ?? 0) > 0) {
        // Close it and anything left open inside it.
        for (;;) {
          const top = open.pop();
          if (!top) break;
          openCount.set(top.name, (openCount.get(top.name) ?? 1) - 1);
          if (top.isHidden) hiddenDepth--;
          if (top.name === tag.name) break;
        }
      }
      continue;
    }
    if (tag.name === 'br' || BLOCK.has(tag.name)) emit('\n');
    if (SKIPPED.has(tag.name) && !tag.isSelfClosing) {
      const close = lower.indexOf(`</${tag.name}`, at);
      if (close < 0) break;
      at = close;
      continue;
    }
    if (VOID.has(tag.name) || tag.isSelfClosing) continue;
    const hidden = isHidden(tag.attributes);
    open.push({ name: tag.name, isHidden: hidden });
    openCount.set(tag.name, (openCount.get(tag.name) ?? 0) + 1);
    if (hidden) hiddenDepth++;
  }
  return pieces
    .join('')
    .split('\n')
    .map(line =>
      line
        .replace(/[​-‍⁠﻿]/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(line => line !== '')
    .join('\n');
}

function partText(
  part: GmailMessagePart,
): { text: string } | { error: DecodeRejection } {
  const encoded = part.body?.data;
  if (encoded === undefined) {
    return part.body?.attachmentId
      ? { error: 'body-not-inline' }
      : { text: '' };
  }
  // base64url: three bytes for every four characters.
  if (Math.floor((encoded.length * 3) / 4) > MAX_BODY_BYTES) {
    return { error: 'oversized-body' };
  }
  const decoded = decodeText(
    Buffer.from(encoded, 'base64url'),
    contentType(part).charset,
  );
  if ('error' in decoded) return decoded;
  return { text: decoded.text.replace(/\r\n?/g, '\n') };
}

/** The message's text: its plain-text part, else its HTML part as text. */
export function messageText(
  payload: GmailMessagePart,
): { text: string } | { error: DecodeRejection } {
  const plain = find(payload, 'text/plain');
  if (plain === TOO_DEEP) return { error: 'nested-too-deep' };
  if (plain) return partText(plain);
  const html = find(payload, 'text/html');
  if (html === TOO_DEEP) return { error: 'nested-too-deep' };
  if (!html) return { error: 'no-text-part' };
  const read = partText(html);
  return 'error' in read ? read : { text: htmlToText(read.text) };
}
