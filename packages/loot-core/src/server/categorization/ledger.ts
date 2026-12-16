import * as db from '#server/db';
import type {
  ReviewCategory,
  ReviewLedger,
  ReviewTransaction,
} from '#shared/categorization/types';

/** A review transaction with what the app's queue shows besides. */
export type AppReviewTransaction = ReviewTransaction & {
  notes: string | null;
  /** The split parent, for a split child. */
  parentId: string | null;
};

type Row = {
  id: string;
  account: string;
  payee: string | null;
  payee_name: string | null;
  payee_transfer_acct: string | null;
  imported_payee: string | null;
  amount: number;
  date: number;
  category: string | null;
  imported_id: string | null;
  notes: string | null;
  parent_id: string | null;
  is_parent: number;
  starting_balance_flag: number;
  transfer_id: string | null;
};

const CHUNK = 500;

/**
 * The budget as the review engine sees it: transactions in open, on-budget
 * accounts that have no category, plus the ones `knownIds` names (those the
 * journal decided), so corrections can be checked without reading every
 * transaction. Eligibility matches the CLI's adapter: split parents,
 * transfers, starting balances and zero amounts are not reviewed.
 */
export function createAppReviewLedger(
  knownIds: () => string[],
): ReviewLedger<AppReviewTransaction> {
  const select = `
    SELECT t.id, t.account, t.payee, p.name AS payee_name,
           p.transfer_acct AS payee_transfer_acct, t.imported_payee, t.amount,
           t.date, t.category, t.imported_id, t.notes, t.parent_id,
           t.is_parent, t.starting_balance_flag, t.transfer_id
      FROM v_transactions_internal_alive t
      JOIN accounts a ON a.id = t.account
      LEFT JOIN payees p ON p.id = t.payee AND p.tombstone = 0
     WHERE a.tombstone = 0 AND a.offbudget = 0 AND a.closed = 0`;
  return {
    async transactions() {
      const rows = await db.all<Row>(
        `${select} AND t.category IS NULL ORDER BY t.date DESC, t.id`,
      );
      const seen = new Set(rows.map(row => row.id));
      const ids = [...new Set(knownIds())].filter(id => !seen.has(id));
      for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        rows.push(
          ...(await db.all<Row>(
            `${select} AND t.id IN (${chunk.map(() => '?').join(',')})`,
            chunk,
          )),
        );
      }
      return rows.map(row => ({
        id: row.id,
        account: row.account,
        payee: row.payee,
        merchant: row.payee_name ?? row.imported_payee ?? '',
        amount: row.amount,
        date: db.fromDateRepr(row.date),
        category: row.category,
        ...(row.imported_id ? { importedId: row.imported_id } : {}),
        notes: row.notes,
        parentId: row.parent_id,
        eligible:
          !row.is_parent &&
          !row.starting_balance_flag &&
          !row.transfer_id &&
          !row.payee_transfer_acct &&
          row.amount !== 0,
      }));
    },
    async categories(): Promise<ReviewCategory[]> {
      const rows = await db.all<{
        id: string;
        name: string;
        is_income: number;
      }>(
        // A category in a hidden group is hidden too.
        `SELECT c.id, c.name, c.is_income
           FROM categories c
           JOIN category_groups g ON g.id = c.cat_group
          WHERE c.tombstone = 0 AND c.hidden = 0
            AND g.tombstone = 0 AND g.hidden = 0`,
      );
      return rows.map(row => ({
        id: row.id,
        name: row.name,
        income: !!row.is_income,
      }));
    },
    async setCategory(id, category) {
      // A plain field write: no rule learning here (the service saves a
      // category for the payee), and null clears the category on undo.
      await db.updateTransaction({ id, category });
    },
  };
}
