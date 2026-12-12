import { domainOf } from './address';
import { headerValues } from './headers';
import type { GmailHeader } from './models';

// Gmail adds its own Authentication-Results above every header the sender
// wrote, so only the topmost one, and only when Gmail added it, is trusted.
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

type Result = { method: string; result: string; props: [string, string][] };

const RESULT = /^([a-z0-9-]+)(?:\/\d+)?=([a-z]+)$/i;
const PROPERTY = /^((?:smtp|header|body|policy)\.[a-z0-9_.-]+)=(\S+)$/i;
const REASON = /^reason=\S+$/i;

/**
 * Each result as `method=result`, an optional `reason=`, then only
 * `ptype.property=value` pairs (comments already removed). Null when any
 * result has anything else: text a sender wrote that escaped a comment or
 * quote, which makes the whole header untrustworthy.
 */
function parseResults(parts: string[]): Result[] | null {
  const results: Result[] = [];
  for (const part of parts) {
    const tokens = part
      .replace(/\s*=\s*/g, '=')
      .trim()
      .split(/\s+/)
      .filter(token => token !== '');
    if (tokens.length === 1 && tokens[0].toLowerCase() === 'none') continue;
    const head = RESULT.exec(tokens[0] ?? '');
    if (!head) return null;
    const props: [string, string][] = [];
    for (const [index, token] of tokens.slice(1).entries()) {
      if (index === 0 && REASON.test(token)) continue;
      const prop = PROPERTY.exec(token);
      if (!prop) return null;
      props.push([prop[1].toLowerCase(), prop[2]]);
    }
    results.push({
      method: head[1].toLowerCase(),
      result: head[2].toLowerCase(),
      props,
    });
  }
  return results;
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
 * Whether Gmail's own Authentication-Results says the sender's domain
 * signed the message: exactly one DMARC result, a pass for that domain, and
 * a passing DKIM signature by it or a parent or child of it (relaxed
 * alignment). Either alone could be text a sender wrote into the header.
 */
export function isAuthenticated(headers: GmailHeader[], senderAddress: string) {
  const [topmost] = headerValues(headers, 'Authentication-Results');
  if (topmost === undefined) return false;
  const parts = resultParts(topmost);
  if (parts === null) return false;
  const [server, ...rest] = parts;
  if (!/^\s*mx\.google\.com(?:\s+\d+)?\s*$/i.test(server)) return false;
  const results = parseResults(rest);
  if (results === null) return false;
  const sender = domainOf(senderAddress);
  const dmarc = results.filter(result => result.method === 'dmarc');
  if (dmarc.length !== 1 || dmarc[0].result !== 'pass') return false;
  const fromDomains = dmarc[0].props.filter(([name]) => name === 'header.from');
  if (fromDomains.length !== 1 || signerDomain(fromDomains[0][1]) !== sender) {
    return false;
  }
  return results.some(
    result =>
      result.method === 'dkim' &&
      result.result === 'pass' &&
      result.props.some(([name, value]) => {
        if (name !== 'header.d' && name !== 'header.i') return false;
        const signer = signerDomain(value);
        return signer !== null && isAligned(signer, sender);
      }),
  );
}
