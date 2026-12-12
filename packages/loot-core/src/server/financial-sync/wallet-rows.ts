import { createPayee } from '#server/accounts/payees';
import * as db from '#server/db';
import type { LedgerPlan } from '#types/models';

import { restoreBankRow } from './link-record';

// The rows a linked funding match adds to a wallet (W2.2 slice 3;
// docs/big-money/FINANCIAL_DATA.md, Funding matches): the leg a card charge
// or bank debit links to, a card's fee, and for unstated funding the payment
// itself. The match owns them, never the source: each is found by its own
// import ID, and the server lists them exactly while the match is linked.
// A derived row the plan no longer names is deleted.

export type WalletRowsResult = {
  added: number;
  updated: number;
  removed: number;
};

const PREFIXES = [
  'big-money:funding:',
  'big-money:fee:',
  'big-money:payment:',
] as const;

type DerivedRow = {
  id: string;
  account: string;
  imported_id: string;
  transfer_id: string | null;
  date: number;
  amount: number;
  tombstone: boolean;
};

async function readDerived(): Promise<DerivedRow[]> {
  const rows = await db.all<
    Omit<DerivedRow, 'tombstone'> & { tombstone: 0 | 1 | null }
  >(
    `SELECT id, account, imported_id, transfer_id, date, amount, tombstone
       FROM v_transactions_internal
      WHERE is_child = 0 AND (${PREFIXES.map(() => 'imported_id LIKE ?').join(' OR ')})`,
    PREFIXES.map(p => `${p}%`),
  );
  return rows.map(r => ({ ...r, tombstone: r.tombstone === 1 }));
}

/**
 * Before any bank row is written, and after the transfers that no longer
 * stand are undone: delete each derived row the plan no longer names. A row
 * still linked to a bank row (its match went away with nothing to undo)
 * gives that row back its own payee and category first, so the bank row
 * stays as its bank has it.
 */
export async function removeWalletRows(plan: LedgerPlan) {
  const listed = new Set((plan.walletRows ?? []).map(w => w.importedId));
  let removed = 0;
  for (const row of await readDerived()) {
    if (row.tombstone || listed.has(row.imported_id)) continue;
    if (row.transfer_id) {
      const other = await db.first<{
        id: string;
        imported_payee: string | null;
        transfer_id: string | null;
        tombstone: 0 | 1 | null;
      }>(
        'SELECT id, imported_payee, transfer_id, tombstone FROM v_transactions_internal WHERE id = ?',
        [row.transfer_id],
      );
      if (other && other.tombstone !== 1 && other.transfer_id === row.id) {
        await restoreBankRow(other);
      }
    }
    // Without Actual's transfer hooks: the bank row was handled above.
    await db.deleteTransaction({ id: row.id });
    removed++;
  }
  return removed;
}

/**
 * After the bank rows are written, before transfers are linked: add each
 * listed derived row the budget does not have, and bring each it has to
 * the plan's amount and date. A row the user deleted stays deleted.
 */
export async function writeWalletRows(plan: LedgerPlan) {
  const rows = await readDerived();
  let added = 0;
  let updated = 0;
  for (const { importedId, transaction } of plan.walletRows ?? []) {
    const mine = rows.filter(r => r.imported_id === importedId);
    const row = mine.find(r => !r.tombstone);
    if (!row) {
      if (mine.length > 0) continue;
      await db.insertTransaction({
        account: transaction.account,
        amount: transaction.amount,
        date: transaction.date,
        imported_id: importedId,
        imported_payee: transaction.imported_payee,
        payee: await createPayee(transaction.imported_payee),
        cleared: !transaction.pending,
      });
      added++;
      continue;
    }
    const date = db.toDateRepr(transaction.date);
    if (row.amount !== transaction.amount || row.date !== date) {
      // Directly, like a bank row linked as a transfer: the transfer hooks
      // would copy the amount onto the charge, which follows its own bank.
      await db.updateTransaction({
        id: row.id,
        amount: transaction.amount,
        date: transaction.date,
      });
      updated++;
    }
  }
  return { added, updated };
}
