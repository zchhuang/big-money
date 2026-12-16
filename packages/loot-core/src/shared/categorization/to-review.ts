/**
 * The transactions Review lists, as a query filter: the same rule as the
 * engine's ledger (`server/categorization/ledger.ts`), which says why each is
 * left out. A test holds the two together.
 */
export const TO_REVIEW_FILTER = {
  category: null,
  is_parent: false,
  starting_balance_flag: false,
  transfer_id: null,
  'payee.transfer_acct': null,
  amount: { $ne: 0 },
  'account.offbudget': false,
  'account.closed': false,
};
