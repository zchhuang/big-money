// Names and notes come from banks, shops and other people. An assistant gets
// them as short, plain data: nothing hidden in them, and no account numbers.

const MAX_LENGTH = 80;
// Controls, and characters that hide text or turn it around.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]+/gu;
/** Card and account numbers, also written with spaces or dashes. */
const LONG_NUMBER = /\d(?:[ -]?\d){7,}/g;
/** In an account's name, its last digits too. A year says nothing. */
const ACCOUNT_DIGITS = /\d{4,}/g;
const isYear = (digits: string) => /^(?:19|20)\d\d$/.test(digits);

export function cleanText(value: string | null | undefined): string | null {
  const text = (value ?? '')
    .replace(HIDDEN, ' ')
    .replace(LONG_NUMBER, '[number]')
    .replace(/\s+/g, ' ')
    .trim();
  if (text === '') return null;
  const letters = [...text];
  return letters.length > MAX_LENGTH
    ? `${letters.slice(0, MAX_LENGTH - 1).join('')}…`
    : text;
}

export function cleanAccountName(name: string): string {
  return (
    cleanText(
      name.replace(ACCOUNT_DIGITS, digits => (isYear(digits) ? digits : '')),
    )
      // What was around the digits: "Checking (…1234)".
      ?.replace(/\s*[([][^\p{L}\p{N}]*[)\]]/gu, '')
      .replace(/[\s.…*x#-]+$/u, '')
      .trim() || 'Account'
  );
}

const withoutCase = (text: string) => text.toLocaleLowerCase();

/** The entries meant by a name: the exact one, else all that contain it. */
export function matchName<T>(
  entries: readonly T[],
  nameOf: (entry: T) => string | null,
  wanted: string,
): T[] {
  const text = withoutCase(wanted.trim());
  const named = entries.map(entry => ({
    entry,
    name: withoutCase(nameOf(entry) ?? ''),
  }));
  const exact = named.filter(({ name }) => name === text);
  return (
    exact.length > 0 ? exact : named.filter(({ name }) => name.includes(text))
  ).map(({ entry }) => entry);
}
