import { domainOf } from './address';
import { headerValues } from './headers';
import type { GmailHeader } from './models';

// Gmail adds its own Authentication-Results above every header the sender
// wrote, so only the topmost one, and only when Gmail added it, is trusted.
const GMAIL = 'mx.google.com';
const DOMAIN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
// Stands for a quoted string, whose content is never read.
const QUOTED = '\u0000';

/**
 * An Authentication-Results value (RFC 8601) split into its parts at `;`,
 * with comments (nested, with quoted pairs) removed and quoted strings
 * replaced by a marker, so text a sender wrote inside either can neither
 * end a part nor read as a result. Null when a quote or comment never
 * closes.
 */
function resultParts(value: string): string[] | null {
  const parts: string[] = [];
  let current = '';
  let comment = 0;
  let quoted = false;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if ((quoted || comment > 0) && char === '\\') {
      i++;
    } else if (quoted) {
      if (char === '"') quoted = false;
    } else if (comment > 0) {
      if (char === '(') comment++;
      else if (char === ')') comment--;
    } else if (char === '"') {
      quoted = true;
      current += QUOTED;
    } else if (char === '(') {
      comment = 1;
      current += ' ';
    } else if (char === ';') {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (quoted || comment > 0) return null;
  parts.push(current);
  return parts;
}

function isAligned(signer: string, sender: string) {
  return (
    signer === sender ||
    sender.endsWith(`.${signer}`) ||
    signer.endsWith(`.${sender}`)
  );
}

// The domain a signature property names: `header.d=example.com` or
// `header.i=@example.com`. Null for anything that is not a plain domain.
function signerDomain(value: string) {
  if (value.includes(QUOTED)) return null;
  const domain = domainOf(value).replace(/\.$/, '');
  return DOMAIN.test(domain) ? domain : null;
}

/**
 * Whether Gmail found a passing DKIM signature by the sender's domain, or a
 * parent or child of it (relaxed alignment), in its own
 * Authentication-Results.
 */
export function isAuthenticated(headers: GmailHeader[], senderAddress: string) {
  const [topmost] = headerValues(headers, 'Authentication-Results');
  if (topmost === undefined) return false;
  const parts = resultParts(topmost);
  if (parts === null) return false;
  const [server, ...results] = parts;
  if (server.trim().split(/\s+/)[0].toLowerCase() !== GMAIL) return false;
  const sender = domainOf(senderAddress);
  return results.some(result => {
    if (!/^\s*dkim\s*=\s*pass(?:\s|$)/i.test(result)) return false;
    return [...result.matchAll(/(?:^|\s)header\.[di]\s*=\s*(\S+)/gi)].some(
      ([, value]) => {
        const signer = signerDomain(value);
        return signer !== null && isAligned(signer, sender);
      },
    );
  });
}
