import type { AccountEntity } from './account';

// A bank, card, or wallet account the sync server's financial module knows,
// and the Actual account its transactions are imported into.
export type FinancialAccountEntity = {
  id: string;
  name: string;
  type: 'bank' | 'credit_card' | 'wallet' | 'loan' | 'investment' | 'other';
  currency: { code: string; scale: number };
  // The budget the server answered for (its cloud file ID) and the Actual
  // account this account fills there. Both are null until it is mapped in
  // that budget; each budget has its own mapping, so one bank account can fill
  // an account in several budgets.
  actualFileId: string | null;
  actualAccountId: AccountEntity['id'] | null;
  // Calendar day (YYYY-MM-DD); earlier transactions are not imported.
  importStartDate: string | null;
  // The connections it came from (a Plaid Item's connectionId, say). The
  // provider's own account ID is never sent.
  connections: { provider: string; connectionId: string }[];
};

/**
 * An account as the Connections screen lists it. `holdings` says whether an
 * investment account's holdings come through: `tracked` once any source
 * reported them (holding nothing counts), `missing` when none has. Null for
 * any other kind of account.
 */
export type FinancialAccountListEntity = FinancialAccountEntity & {
  holdings: 'tracked' | 'missing' | null;
  /**
   * When it is not mapped in this budget: the mapped account it looks like
   * (same institution, account type and last digits, through another
   * connection), a bank account linked again. Mapping it plainly is refused;
   * it replaces that account instead. Null otherwise; absent from an older
   * server.
   */
  looksLike?: string | null;
  /**
   * The account that took over when this bank account was linked again, so a
   * reader counts it once. Only when the server is certain; null otherwise.
   * Both fields are the server's answer, for accounts of this profile, and
   * absent from an older server.
   */
  supersededBy?: string | null;
  /**
   * Accounts that may be this bank account linked again, where that is not
   * certain. Both still count; the owner has to say.
   */
  maybeSameAs?: string[];
  /**
   * A person keeps it out of this budget: unmapped here, or "Don't import"
   * chosen. Choices made before the server recorded them are not known.
   */
  leftOut?: boolean;
  /**
   * Nobody has decided about it, in any budget of this profile, and a live
   * connection reports it: the app may add it by itself. Absent from an
   * older server, so nothing is added then.
   */
  undecided?: boolean;
  /** One entry for each connection it comes from. */
  collections: AccountCollection[];
};

/**
 * When one connection last collected an account. `seenAt` is when the
 * provider last returned it, null before that was recorded. `missing` is
 * true when that connection's latest refresh left it out: the provider
 * stopped returning it, so nothing new arrives through it.
 */
export type AccountCollection = {
  provider: string;
  connectionId: string;
  seenAt: string | null;
  missing: boolean;
};
