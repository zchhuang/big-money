// What a bank writes around a business's name, cut off without guessing. When
// in doubt the name is left as the bank sent it: two businesses under one name
// is worse than a number too many.

// Here a number can be the only thing that tells two payees apart. A check
// card is an ordinary card.
const NUMBER_MATTERS =
  /\b(?:(?:check|cheque|chk)s?(?!\s?(?:card|crd)\b)|transfers?|xfe?r|trnsfr|tfr|wire|acc(?:oun)?t|loan|mortgage|policy|ending|zelle|venmo|pay\s?pal|cash\s?app)\b/i;

/**
 * Whether a name speaks of a check, an account or a payment to anyone, where
 * one name for all would put different people together.
 */
export function namesAnyone(name: string): boolean {
  return NUMBER_MATTERS.test(name);
}

// Square, Toast, Shopify, Clover and Lightspeed.
const CARD_READER = /^(?:sq|tst|sp|cke|ls)\s?\*\s*/i;

const STORE_NUMBER = /\s*#\s?\d+(?=\s|$)/g;

const ENDINGS = [
  // A phone number, and the state after it.
  /\s(?:1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}(?:\s+[a-z]{2})?$/i,
  // Four digits or more, but no year: "The Larder 1920" is a name.
  /\s(?!(?:1[7-9]|20)\d{2}$)[a-z]?\d{4,}$/i,
  // An order code: six or more characters, letters and digits taking turns.
  /[\s*](?=(?:[a-z]*\d){2})(?=[a-z\d]*(?:\d[a-z]+\d|[a-z]\d+[a-z]))[a-z\d]{6,}$/i,
  // What was around them.
  /[\s*#,-]+$/,
];

/**
 * A bank's name for a payee without the card reader's mark, store and phone
 * numbers and order codes: "SQ *BLUE BTL 0423" is "BLUE BTL". Returns the name
 * as it came when there is nothing to cut or too little would be left.
 */
export function tidyBankName(name: string): string {
  const original = name.trim();
  if (namesAnyone(original)) return original;

  let tidy = original.replace(CARD_READER, '').replace(STORE_NUMBER, '');
  let before: string;
  do {
    before = tidy;
    for (const ending of ENDINGS) tidy = tidy.replace(ending, '');
  } while (tidy !== before);
  tidy = tidy.replace(/\s+/g, ' ').trim();

  return /\p{L}.*\p{L}/u.test(tidy) ? tidy : original;
}
