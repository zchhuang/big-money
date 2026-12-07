import type { AccountEntity } from './account';

// A bank, card, or wallet account the sync server's financial module knows,
// and the Actual account its transactions are imported into.
export type FinancialAccountEntity = {
  id: string;
  name: string;
  type: 'bank' | 'credit_card' | 'wallet' | 'loan' | 'investment' | 'other';
  currency: { code: string; scale: number };
  // The budget file (its cloud file ID) and Actual account this account
  // fills. Both are null until the user maps it; one bank account fills one
  // account in one of the user's budgets.
  actualFileId: string | null;
  actualAccountId: AccountEntity['id'] | null;
  // Calendar day (YYYY-MM-DD); earlier transactions are not imported.
  importStartDate: string | null;
};
