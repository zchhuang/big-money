import type { GmailHeader } from './models';

// Header values with any folding undone.
function unfold(value: string) {
  return value.replace(/\r?\n[ \t]+/g, ' ');
}

/** Every value of a header, in message order (the topmost first). */
export function headerValues(headers: GmailHeader[], name: string) {
  const wanted = name.toLowerCase();
  return headers
    .filter(header => header.name.toLowerCase() === wanted)
    .map(header => unfold(header.value));
}

export function headerValue(headers: GmailHeader[], name: string) {
  return headerValues(headers, name)[0] ?? null;
}

/** Bytes as text in a charset; null when the charset is unknown or the bytes are not valid in it. */
export function decodeText(
  bytes: Uint8Array,
  charset: string,
): { text: string } | { error: 'unsupported-charset' | 'undecodable-text' } {
  let decoder: InstanceType<typeof TextDecoder>;
  try {
    decoder = new TextDecoder(charset.trim().toLowerCase(), { fatal: true });
  } catch {
    return { error: 'unsupported-charset' };
  }
  try {
    return { text: decoder.decode(bytes) };
  } catch {
    return { error: 'undecodable-text' };
  }
}

const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

function wordBytes(encoding: string, content: string) {
  if (encoding.toUpperCase() === 'B') return Buffer.from(content, 'base64');
  const bytes: number[] = [];
  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    const hex = content.slice(i + 1, i + 3);
    if (char === '_') {
      bytes.push(0x20);
    } else if (char === '=' && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(char.charCodeAt(0));
    }
  }
  return Uint8Array.from(bytes);
}

/**
 * Decodes RFC 2047 encoded words (`=?UTF-8?B?...?=`). Whitespace between
 * two encoded words is dropped, as the RFC says. A word in an unknown
 * charset, or not valid in its charset, is left as it was.
 */
export function decodeEncodedWords(value: string) {
  const joined = value.replace(
    /(=\?[^?\s]+\?[BbQq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[BbQq]\?[^?\s]*\?=)/g,
    '$1',
  );
  return joined.replace(
    ENCODED_WORD,
    (word, charset: string, encoding, content) => {
      // RFC 2231 allows a language after the charset: UTF-8*en.
      const decoded = decodeText(
        wordBytes(encoding, content),
        charset.split('*')[0],
      );
      return 'text' in decoded ? decoded.text : word;
    },
  );
}

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
// RFC 5322's obsolete zone names, as hours from UTC.
const ZONES: Record<string, number> = {
  ut: 0,
  utc: 0,
  gmt: 0,
  z: 0,
  est: -5,
  edt: -4,
  cst: -6,
  cdt: -5,
  mst: -7,
  mdt: -6,
  pst: -8,
  pdt: -7,
};
const DATE =
  /^\s*(?:[A-Za-z]{3}\s*,\s*)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?\s+([+-]\d{4}|[A-Za-z]{1,3})\s*(?:\([^)]*\)\s*)?$/;

function pad(value: number) {
  return String(value).padStart(2, '0');
}

/**
 * An RFC 5322 `Date` header as ISO 8601 in its own offset, such as
 * `2026-12-11T14:03:22-08:00`. Null when it is not a real date and time.
 */
export function parseMailDate(value: string): string | null {
  const match = DATE.exec(value);
  if (!match) return null;
  const [
    ,
    dayText,
    monthText,
    yearText,
    hourText,
    minuteText,
    secondText,
    zone,
  ] = match;
  const month = MONTHS.indexOf(monthText.toLowerCase());
  const [day, year, hour, minute] = [
    dayText,
    yearText,
    hourText,
    minuteText,
  ].map(Number);
  const second = secondText === undefined ? 0 : Number(secondText);
  if (month < 0 || year < 1970 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const calendar = new Date(Date.UTC(year, month, day));
  if (calendar.getUTCMonth() !== month || calendar.getUTCDate() !== day) {
    return null;
  }
  let offsetMinutes: number;
  if (/^[+-]\d{4}$/.test(zone)) {
    const hours = Number(zone.slice(1, 3));
    const minutes = Number(zone.slice(3, 5));
    // No zone is more than 14 hours from UTC.
    if (minutes > 59 || hours > 14) return null;
    offsetMinutes = (zone[0] === '-' ? -1 : 1) * (hours * 60 + minutes);
  } else {
    const hours = ZONES[zone.toLowerCase()];
    if (hours === undefined) return null;
    offsetMinutes = hours * 60;
  }
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absolute = Math.abs(offsetMinutes);
  return `${yearText}-${pad(month + 1)}-${pad(day)}T${hourText}:${minuteText}:${pad(second)}${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
}
