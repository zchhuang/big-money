/**
 * Big Money: money someone owes the user back for one transaction, such as
 * their share of a dinner the user paid for. Tracking only: balances, net
 * worth and the budget never read it.
 */
export type MoneyOwedEntity = {
  /** The transaction's id: one record per transaction. */
  id: string;
  /** Who owes it. */
  person: string;
  /** What is owed, in cents, more than 0. */
  amount: number;
  /** What has been paid back so far, in cents. */
  repaid: number;
  /** When the last repayment was recorded, `YYYY-MM-DD`. */
  repaid_date: string | null;
  /** How it is paid back, such as Venmo. */
  method: string | null;
};

/** A record with what the list of money owed shows of its transaction. */
export type MoneyOwedItem = MoneyOwedEntity & {
  date: string;
  /** The transaction's own amount, in cents. */
  transactionAmount: number;
  payee: string | null;
  account: string | null;
  notes: string | null;
};
