import type {
  AccountBase,
  AuthGetResponse,
  CreditCardLiability,
  Holding,
  IdentityGetResponse,
  InvestmentAccount,
  InvestmentTransaction,
  MortgageLiability,
  Security,
  StudentLoan,
  Transaction,
} from 'plaid/legacy';

// Preserve Plaid's full account/subtype, currency, balance and product schemas.
// These are provider records, not Actual ledger entries: Plaid transactions
// have the opposite cash-flow sign convention and investments use quantities.
export type FinancialData = {
  account: AccountBase;
  transaction: Transaction;
  security: Security;
  holding: Holding;
  investment_transaction: InvestmentTransaction;
  // The accounts a holdings read covered: one with no holding records holds
  // nothing, rather than not having been read.
  investment_account: InvestmentAccount;
  // The span of dates the investment activity reads cover (one record, id
  // `covered`); within it, the stored activity is what Plaid last returned.
  activity_window: ActivityWindow;
  liability: CreditCardLiability | MortgageLiability | StudentLoan;
  auth: AuthGetResponse;
  identity: IdentityGetResponse;
};
export type ActivityWindow = {
  from: string; // Calendar dates, inclusive.
  to: string;
  readAt: string; // When the last daily read was made.
  // A holdings read has brought something new since `readAt`: the next refresh
  // reads activity whatever the hour. Kept here so a failed read stays due.
  isBehindHoldings?: boolean;
};
export type RecordKind = keyof FinancialData;
export type FinancialRecord = {
  [Kind in RecordKind]: {
    kind: Kind;
    id: string;
    accountId?: string;
    data: FinancialData[Kind];
  };
}[RecordKind];
