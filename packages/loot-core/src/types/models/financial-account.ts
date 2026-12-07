import type { AccountEntity } from './account';

// A bank, card, or wallet account the sync server's financial module knows,
// and the Actual account its transactions are imported into.
export type FinancialAccountEntity = {
  id: string;
  name: string;
  type: 'bank' | 'credit_card' | 'wallet' | 'loan' | 'investment' | 'other';
  currency: { code: string; scale: number };
  actualAccountId: AccountEntity['id'] | null;
  // Calendar day (YYYY-MM-DD); earlier transactions are not imported.
  importStartDate: string | null;
};
