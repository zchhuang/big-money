// Which bank transactions may be asked about, and under what name. Pure. It
// reads the server's own record of the transaction, never what the app says
// about it, so neither a payee the owner typed nor a row of another origin can
// be sent. When in doubt, the transaction is left out.
import type { CategorizeItem } from './tasks/categorize';

/** What the financial module knows about one transaction. */
export type BankTransaction = {
  id: string;
  /** Integer minor units; money out is negative. */
  minor: string;
  isRemoved: boolean;
  /**
   * Who the source says it was; absent when it names no one. `entityId` is
   * the source's own ID for a business it recognized.
   */
  counterparty?: {
    name: string;
    kind: 'merchant' | 'person';
    entityId?: string;
  };
  /** Whether the source calls it a transfer; absent when it does not say. */
  transferHint?: boolean;
  /** One side of a transfer between the person's own accounts. */
  isMatchedTransfer: boolean;
  /** Every text the source sent about it, only ever searched. */
  sourceTexts: string[];
};

// Ways people pay each other. The name beside one of these can be a person's,
// and the app cannot tell, so a shop paid through one is left out as well.
const PAYS_PEOPLE = new RegExp(
  [
    // Often run together with a reference ("PAYPALINST", "VENMO8812"), and
    // the short forms cards show for PayPal and Cash App.
    String.raw`\b(?:venmo|zelle|pay\s?pal|xoom|moneygram|remitly)`,
    String.raw`\b(?:pp|sqc|zel)\s?\*`,
    String.raw`\b(?:cash\s?app|(?:square|apple)\s?cash)\b`,
    String.raw`\b(?:(?:google|facebook|messenger|meta|samsung|quick)\s?pay|gpay)\b`,
    String.raw`\b(?:popmoney|(?:transfer\s?)?wise|western\s?union|money\s?gram)\b`,
    String.raw`\b(?:world\s?remit|revolut|e-?transfer|interac|bizum|swish)\b`,
    String.raw`\b(?:p2p|person[\s-]to[\s-]person)\b`,
  ].join('|'),
  'i',
);
const IS_TRANSFER = /\b(?:transfers?|xfe?r|trnsfr|tfr|wire)\b/i;
// Ways banks move money to or from anyone, with the name written beside them.
// A check card is an ordinary card.
const NAMES_ANYONE = new RegExp(
  [
    String.raw`\b(?:check|cheque|chk)s?\b(?!\s?(?:card|crd))`,
    String.raw`\bach\b.*\bfrom\b`,
    String.raw`\bbill[\s-]?(?:pay(?:ments?)?|pa?y?mts?)\b`,
  ].join('|'),
  'i',
);

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const DATE_IN_WORDS = new RegExp(
  String.raw`\b\d{1,2}\s?${MONTH}(?:\s?\d{2,4})?\b|\b${MONTH}\s?\d{1,2}(?:,?\s\d{2,4})?\b`,
  'gi',
);
const CURRENCY = 'USD|EUR|GBP|CAD|AUD|NZD|JPY|CHF|MXN|INR|CNY|SEK|NOK|DKK';
const AMOUNT_WITH_CODE = new RegExp(
  String.raw`\b\d[\d.,]*\s?(?:${CURRENCY})\b|\b(?:${CURRENCY})\s?\d[\d.,]*`,
  'gi',
);
const CARD_NUMBER =
  /\b(?:card|crd|acct|account)\s?(?:no\.?|ending(?:\s+in)?)?\s?[#x*]*\d+\b/gi;

const LONGEST_NAME = 100;

/**
 * What may be asked about the transaction, or null to leave it out. With
 * `recognizedOnly`, a name the source did not recognize as a business is left
 * out, since it can be whatever the bank wrote. Only a model on the owner's
 * own network may be asked without it.
 */
export function businessOf(
  transaction: BankTransaction,
  { recognizedOnly = true }: { recognizedOnly?: boolean } = {},
): CategorizeItem | null {
  const { counterparty, minor } = transaction;
  if (
    counterparty?.kind !== 'merchant' ||
    (recognizedOnly && !counterparty.entityId) ||
    // The source has to say that it is no transfer; silence is not enough.
    transaction.transferHint !== false ||
    transaction.isMatchedTransfer ||
    transaction.isRemoved ||
    /^-?0*$/.test(minor) ||
    [counterparty.name, ...transaction.sourceTexts].some(
      text =>
        PAYS_PEOPLE.test(text) ||
        IS_TRANSFER.test(text) ||
        NAMES_ANYONE.test(text),
    )
  ) {
    return null;
  }
  const business = cleanName(counterparty.name);
  return business === null
    ? null
    : { business, money: minor.startsWith('-') ? 'out' : 'in' };
}

/**
 * A business name without what banks glue to it: email addresses, dates,
 * amounts, and runs of digits that can be a card, phone, order or account
 * number. Null when no word is left.
 */
export function cleanName(name: string): string | null {
  const clean = name
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\S+@\S+/g, ' ')
    .replace(/\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b|\b\d{1,2}\/\d{1,2}\b/g, ' ')
    .replace(DATE_IN_WORDS, ' ')
    .replace(AMOUNT_WITH_CODE, ' ')
    .replace(CARD_NUMBER, ' ')
    .replace(/[$€£¥]\s?\d[\d.,]*|\b\d[\d,]*[.,]\d{2}\b/g, ' ')
    // An order or reference code: letters and digits taking turns.
    .replace(
      /\b(?=(?:\w*\d){2})(?=\w*(?:\d[a-z]+\d|[a-z]\d+[a-z]))\w{5,}\b/gi,
      ' ',
    )
    .replace(/\+?\(?\d(?:[\s().-]*\d){3,}/g, ' ')
    // What was around them: "#", "XXXX", a dash.
    .replace(/(?:^|\s)(?:[#*-]+|x{2,})(?=\s|$)/gi, ' ')
    .replace(/^[\s#*-]+|[\s#*-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LONGEST_NAME)
    .trim();
  return /\p{L}{2}/u.test(clean) ? clean : null;
}

/** Every text inside a source's raw record, whatever its shape. */
export function textsIn(raw: unknown): string[] {
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.flatMap(textsIn);
  return typeof raw === 'object' && raw !== null
    ? Object.values(raw).flatMap(textsIn)
    : [];
}
