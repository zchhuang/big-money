import { getAccountDb } from '../src/account-db';
import {
  allowSharedActualAccounts,
  restoreOneLinkPerActualAccount,
} from '../src/financial/links-migration';

// Several bank accounts may feed one budget account
// (docs/big-money/FINANCIAL_DATA.md, Account mapping).
export async function up() {
  allowSharedActualAccounts(getAccountDb().db);
}

export async function down() {
  const { removed } = restoreOneLinkPerActualAccount(getAccountDb().db);
  if (removed > 0) {
    console.warn(
      `${removed} bank account links were removed because they shared a budget account with another; map those accounts again after upgrading`,
    );
  }
}
