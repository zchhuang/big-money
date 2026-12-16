import { schema, schemaConfig } from '#server/aql';
import { appendWhere, compileQuery } from '#server/aql/compiler';
import { isHappyPathQuery } from '#server/aql/schema/executors';
import * as db from '#server/db';
import { q } from '#shared/query';
import type { QueryState } from '#shared/query';

/**
 * What a day's transactions moved. Every amount is counted in exactly one of
 * these, so together they are the change in balance.
 */
export type DayFigures = {
  date: string;
  /** Transactions as the table lists them: a split is one. */
  count: number;
  /** Money that left, zero or less. */
  out: number;
  /** Money that came in. */
  in: number;
  /** Between two accounts of this budget. */
  transfers: number;
  /** What accounts held when they were added. */
  starting: number;
  /** Changes in what an account is worth, where no money moved. */
  revalued: number;
};

const ALIVE = 'v_transactions_internal_alive v_transactions_internal';

/**
 * Adds up, per day, every transaction a query matches, however many are
 * loaded. A split counts by its parts, as one may be a transfer and another
 * spending. When the split itself matches, all its parts count; when only
 * some parts do, only those.
 */
export async function getTransactionFigures({
  query: { filterExpressions },
}: {
  query: Pick<QueryState, 'filterExpressions'>;
}): Promise<DayFigures[]> {
  const matching = {
    ...q('transactions').options({ splits: 'all' }).select('id').serialize(),
    filterExpressions,
  };
  const { sqlPieces } = compileQuery(matching, schema, schemaConfig);
  const { joins, where } = sqlPieces;

  // The parts of a split share its account and date, so with no other filter
  // there is nothing to look up.
  const isWhole = isHappyPathQuery(matching);
  const matched = `
    SELECT v_transactions_internal.id FROM ${ALIVE} ${joins} ${where}`;
  const source = isWhole
    ? `SELECT v_transactions_internal.* FROM ${ALIVE} ${joins}
       ${appendWhere(where, 'v_transactions_internal.is_parent = 0')}`
    : `SELECT t.* FROM v_transactions_internal_alive t
       WHERE t.is_parent = 0
         AND (t.id IN matched OR t.parent_id IN matched)`;

  const rows = await db.all<Omit<DayFigures, 'date'> & { date: number }>(`
    WITH ${isWhole ? '' : `matched AS (${matched}),`}
    kinds AS (
      SELECT t.date, t.amount, IFNULL(t.parent_id, t.id) AS listed,
        CASE
          WHEN t.starting_balance_flag = 1 THEN 'starting'
          WHEN t.imported_id LIKE 'big-money:valuation:%' THEN 'revalued'
          WHEN t.transfer_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM transactions other
            WHERE other.id = t.transfer_id AND other.tombstone = 0
          ) THEN 'transfer'
          WHEN t.amount < 0 THEN 'out'
          ELSE 'in'
        END AS kind
      FROM (${source}) t
    )
    SELECT date, COUNT(DISTINCT listed) AS count,
      SUM(CASE WHEN kind = 'out' THEN amount ELSE 0 END) AS "out",
      SUM(CASE WHEN kind = 'in' THEN amount ELSE 0 END) AS "in",
      SUM(CASE WHEN kind = 'transfer' THEN amount ELSE 0 END) AS transfers,
      SUM(CASE WHEN kind = 'starting' THEN amount ELSE 0 END) AS starting,
      SUM(CASE WHEN kind = 'revalued' THEN amount ELSE 0 END) AS revalued
    FROM kinds GROUP BY date ORDER BY date DESC`);
  return rows.map(row => ({ ...row, date: db.fromDateRepr(row.date) }));
}
