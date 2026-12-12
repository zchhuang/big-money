import { decodeEncodedWords } from './headers';

const ADDRESS =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

export type Mailbox = { address: string; name: string };

/**
 * The one mailbox in a `From` or `To` header, read in a single pass that
 * skips quoted strings and comments. Null for several mailboxes, a group,
 * an address in an unusual form (quoted local part, IP literal), or none.
 */
export function parseMailbox(raw: string): Mailbox | null {
  let display = '';
  const angles: string[] = [];
  let angle: string | null = null;
  let quoted = false;
  let comment = 0;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (char === '\\' && (quoted || comment > 0)) {
      if (quoted) display += raw[i + 1] ?? '';
      i++;
    } else if (comment > 0) {
      if (char === '(') comment++;
      else if (char === ')') comment--;
    } else if (quoted) {
      if (char === '"') quoted = false;
      else display += char;
    } else if (angle !== null) {
      if (char === '>') {
        angles.push(angle);
        angle = null;
      } else {
        angle += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === '(') {
      comment = 1;
    } else if (char === '<') {
      angle = '';
    } else if (char === ',' || char === ':' || char === ';' || char === '>') {
      return null;
    } else {
      display += char;
    }
  }
  if (quoted || comment > 0 || angle !== null || angles.length > 1) {
    return null;
  }
  const address = (angles.length === 1 ? angles[0] : display).trim();
  if (!ADDRESS.test(address)) return null;
  const name =
    angles.length === 1
      ? decodeEncodedWords(display)
          .replace(/[<>"]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  return { address, name };
}

export function formatSender({ address, name }: Mailbox) {
  return name === '' ? address : `${name} <${address}>`;
}

export function domainOf(address: string) {
  return address.slice(address.lastIndexOf('@') + 1).toLowerCase();
}
