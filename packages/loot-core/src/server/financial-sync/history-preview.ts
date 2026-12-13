import { matchTransactions } from '#server/accounts/sync';
import * as db from '#server/db';
import { readTotals } from '#server/financial-sync/bank-balance';
import type { ReplacementPreview } from '#server/financial-sync/replacement';
import { addDays, monthFromDate, subDays } from '#shared/months';
import type {
  LedgerPlan,
  MappingPreview,
  PlannedTransaction,
} from '#types/models';

// What mapping a bank account to a budget account would do to that account,
// before anything is written (W2.3 slice 1, plans/w2-3-history.md), and the
// adoption of rows the user already has.

/** Actual's import matches rows of the same amount this many days apart. */
const MATCH_WINDOW_DAYS = 7;

/** A budget row a planned row overlaps. */
export type OverlapRow = {
  id: string;
  date: string;
  amount: number;
  payee: string | null;
  /** Another source's import ID; null for a row entered by hand. */
  importedId: string | null;
  /** A split: Actual's import merges into a hand-entered one. */
  split: boolean;
  /** Pending now; a row that takes a bank transaction takes its status. */
  pending: boolean;
};

/**
 * - `merges`: Actual's import merges it into the row anyway (a row with no
 *   import ID): no copy, nothing to choose.
 * - `adopt`: one row of another source fits, and fits no other planned row.
 *   Adopted by default.
 * - `choose`: more than one row fits, or the row fits more than one planned
 *   row. Nothing is adopted until the user picks.
 * - `held`: the only rows that fit are reconciled, split or one side of a
 *   transfer. They are never adopted, and a reconciled row Actual would
 *   merge keeps the bank's row out of the budget. In an account on Actual's
 *   own bank sync every overlap is held (`actual-bank-sync`): that sync
 *   re-reads recent rows on each run and would add copies of adopted ones
 *   or hand their import IDs to its own rows. Turn it off for the account
 *   first.
 */
export type OverlapKind = 'merges' | 'adopt' | 'choose' | 'held';

/** Most restrictive first: the order `reasons` lists them in. */
const HELD_REASONS = [
  'actual-bank-sync',
  'reconciled',
  'transfer',
  'split',
] as const;
export type HeldReason = (typeof HELD_REASONS)[number];

function byRestriction(reasons: Iterable<HeldReason>): HeldReason[] {
  const found = new Set(reasons);
  return HELD_REASONS.filter(reason => found.has(reason));
}

export type Overlap = {
  kind: OverlapKind;
  /**
   * For `held`: every reason the rows cannot take the bank's row, the most
   * restrictive first.
   */
  reasons?: HeldReason[];
  transaction: PlannedTransaction;
  rows: OverlapRow[];
};

export type HistorySummary = {
  rows: number;
  pending: number;
  /** By calendar month, oldest first; amounts in hundredths. */
  months: Array<{
    month: string;
    rows: number;
    inflow: number;
    outflow: number;
  }>;
  /**
   * The opening row's amount, when the bank reports a balance and the sync
   * would write or update it here: null when it already sits in another
   * account (a move) or the user deleted it. It is written only while the
   * account holds no rows of the user's own (`ownRowsOutside`, and the
   * overlap rows the user's choices leave).
   */
  opening: number | null;
};

/** Planned rows already in the budget, by the account they sit in. */
export type HistoryAlready = {
  /** Null for rows another device wrote that this one has not synced. */
  account: string | null;
  name: string | null;
  rows: number;
};

/**
 * A row of the user's own in this account that fits a bank transaction
 * already in the budget in another account: the sync leaves both.
 */
export type HistoryAlsoHere = {
  transaction: PlannedTransaction;
  account: string;
  name: string | null;
  rows: OverlapRow[];
};

/**
 * In hundredths, posted rows only on every side, as the balance check
 * compares them.
 */
export type HistoryBalances = {
  /** What the bank reports, or null when it reports no balance. */
  bank: number | null;
  /** The budget account's posted balance now. */
  account: number;
  /** The posted rows the sync would add, before the user's choices. */
  adds: number;
  /**
   * How much the rows already linked in this account, and its opening,
   * change when the sync brings them to the bank's amounts (a reconciled
   * row keeps its own).
   */
  follows: number;
  /** Pending rows, in the account and among those the sync would add. */
  pending: number;
  /**
   * How many transactions already linked here change amount, leaving out
   * status moves and the opening.
   */
  amountsChanged: number;
};

export type HistoryPreview = MappingPreview & {
  /** The rows the sync would add, and the opening. */
  summary: HistorySummary;
  overlaps: Overlap[];
  /** The budget account follows Actual's own bank sync, which adds copies. */
  bankSync: boolean;
  already: HistoryAlready[];
  alsoHere: HistoryAlsoHere[];
  /** Rows of the user's own in the account that meet no bank transaction. */
  ownRowsOutside: number;
  balances: HistoryBalances;
  /**
   * The sync holds the opening (`missing-row`) until this device has the
   * rows, or the opening, another device wrote.
   */
  openingWaits: boolean;
  /** The bank's opening is already a live row of this account. */
  openingHere: boolean;
  /**
   * The sync holds that row where it is, though the bank changed it: it is
   * reconciled (`locked`), or a split whose amount changes (`split`). The
   * summary's opening is then the row's own amount.
   */
  openingHeld: boolean;
  /**
   * A replacement (W2.3 slice 4): the old link's rows the new one takes
   * over, those to choose between, and those it keeps. The summary and the
   * overlaps cover only the rest.
   */
  replacement?: ReplacementPreview;
};

export function summarize(
  transactions: readonly PlannedTransaction[],
  opening: number | null,
): HistorySummary {
  const months = new Map<string, HistorySummary['months'][number]>();
  let pending = 0;
  for (const transaction of transactions) {
    if (transaction.pending) pending++;
    const month = monthFromDate(transaction.date);
    const entry = months.get(month) ?? {
      month,
      rows: 0,
      inflow: 0,
      outflow: 0,
    };
    entry.rows++;
    if (transaction.amount > 0) entry.inflow += transaction.amount;
    else entry.outflow += transaction.amount;
    months.set(month, entry);
  }
  return {
    rows: transactions.length,
    pending,
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    opening,
  };
}

type Holder = {
  id: string;
  account: string;
  date: number;
  amount: number;
  pending: 0 | 1 | null;
  reconciled: 0 | 1 | null;
  is_parent: 0 | 1 | null;
  tombstone: 0 | 1 | null;
};
const HOLDER =
  'id, account, date, amount, pending, reconciled, is_parent, tombstone';

/** The budget row that holds a planned row, live or deleted, if any. */
async function holderOf(
  actualTransactionId: string | null,
  importedId: string,
): Promise<Holder | null> {
  if (actualTransactionId !== null) {
    const linked = await db.first<Holder>(
      `SELECT ${HOLDER} FROM v_transactions_internal WHERE id = ?`,
      [actualTransactionId],
    );
    if (linked) return linked;
  }
  return db.first<Holder>(
    `SELECT ${HOLDER} FROM v_transactions_internal
      WHERE imported_id = ? ORDER BY tombstone LIMIT 1`,
    [importedId],
  );
}

// A live row of the user's own: not one the sync wrote.
const OWN_ROW = `tombstone = 0 AND is_child = 0
  AND (imported_id IS NULL OR imported_id NOT LIKE 'big-money:%')`;

/**
 * What a mapping would do to a budget account, beyond the server's plan:
 * the rows it adds and where the others already sit, the overlaps, and the
 * figures the screen needs to say whether the opening is written. Reads
 * only. `account` null is a new account, which holds nothing.
 */
export async function describeHistory(
  account: string | null,
  preview: MappingPreview,
): Promise<Omit<HistoryPreview, keyof MappingPreview>> {
  const adds: PlannedTransaction[] = [];
  const sitting = new Map<string | null, PlannedTransaction[]>();
  // A row linked here takes the bank's amount and status: it leaves the
  // side it is on for the bank's.
  let follows = 0;
  let pendingFollows = 0;
  let amountsChanged = 0;
  // As `decideBankChange`: a row the bank has not changed is left alone,
  // whatever it is; a changed one is held where it is when reconciled
  // (`locked`), or when a split's amount changes (`split`). Returns whether
  // it is held.
  function follow(
    holder: Holder,
    planned: PlannedTransaction,
    isOpening = false,
  ): boolean {
    if (holder.account !== account) return false;
    const amountChanges = planned.amount !== holder.amount;
    const changes =
      amountChanges ||
      planned.pending !== !!holder.pending ||
      db.toDateRepr(planned.date) !== holder.date;
    if (!changes) return false;
    if (holder.reconciled || (holder.is_parent && amountChanges)) return true;
    if (!isOpening && amountChanges) amountsChanged += 1;
    if (holder.pending) pendingFollows -= holder.amount;
    else follows -= holder.amount;
    if (planned.pending) pendingFollows += planned.amount;
    else follows += planned.amount;
    return false;
  }
  // The sync's own test (`unsynced`): a row the server was told about that
  // is not here by its id, even when a copy holds its import ID.
  let unsynced = false;
  for (const { actualTransactionId, transaction } of preview.upserts) {
    const holder = await holderOf(actualTransactionId, transaction.imported_id);
    if (actualTransactionId !== null && holder?.id !== actualTransactionId) {
      unsynced = true;
    }
    if (!holder) {
      // Written by another device that this one has not synced with.
      if (actualTransactionId !== null) {
        sitting.set(null, [...(sitting.get(null) ?? []), transaction]);
      } else {
        adds.push(transaction);
      }
      continue;
    }
    // A row the user deleted stays deleted.
    if (holder.tombstone) continue;
    // A copy holding the import ID of a row acknowledged elsewhere: the
    // sync changes nothing (`mapping-conflict`).
    if (actualTransactionId === null || holder.id === actualTransactionId) {
      follow(holder, transaction);
    }
    sitting.set(holder.account, [
      ...(sitting.get(holder.account) ?? []),
      transaction,
    ]);
  }
  const nameOf = async (id: string | null) =>
    id === null ? null : ((await db.getAccount(id))?.name ?? null);

  const already: HistoryAlready[] = [];
  const alsoHere: HistoryAlsoHere[] = [];
  for (const [where, transactions] of sitting) {
    const name = await nameOf(where);
    already.push({ account: where, name, rows: transactions.length });
    if (account === null || where === null || where === account) continue;
    for (const transaction of transactions) {
      const rows = await db.all<CandidateQuery>(
        `SELECT t.id, t.date, t.amount, t.imported_id, t.reconciled,
                t.is_parent, t.transfer_id, t.pending, p.name AS payee_name
           FROM v_transactions_internal t
           LEFT JOIN payees p ON p.id = t.payee
          WHERE t.account = ? AND t.amount = ? AND t.date >= ? AND t.date <= ?
            AND t.tombstone = 0 AND t.is_child = 0
            AND (t.imported_id IS NULL OR t.imported_id NOT LIKE 'big-money:%')`,
        [
          account,
          transaction.amount,
          db.toDateRepr(subDays(transaction.date, MATCH_WINDOW_DAYS)),
          db.toDateRepr(addDays(transaction.date, MATCH_WINDOW_DAYS)),
        ],
      );
      if (rows.length > 0) {
        alsoHere.push({
          transaction,
          account: where,
          name,
          rows: rows.map(toRow),
        });
      }
    }
  }

  const overlaps = await findOverlaps(account, adds);
  const inOverlaps = new Set(overlaps.flatMap(o => o.rows.map(r => r.id)));
  const own =
    account === null
      ? []
      : await db.all<{ id: string }>(
          `SELECT id FROM v_transactions_internal WHERE account = ? AND ${OWN_ROW}`,
          [account],
        );
  const totals =
    account === null ? undefined : (await readTotals([account])).get(account);

  const opening = preview.openings.at(0);
  // The sync writes no opening of zero.
  let openingAmount: number | null = opening?.transaction.amount || null;
  let openingWaits = false;
  let openingHere = false;
  let openingHeld = false;
  if (opening) {
    const holder = await holderOf(
      opening.actualTransactionId,
      opening.transaction.imported_id,
    );
    if (
      holder &&
      opening.actualTransactionId !== null &&
      holder.id !== opening.actualTransactionId
    ) {
      // The acknowledged row has not reached this device. A live copy
      // holding its import ID holds the opening as `duplicate-rows`, a
      // deleted one as `missing-row`: either way it waits for that row.
      openingWaits = true;
    } else if (holder && (holder.tombstone || holder.account !== account)) {
      openingAmount = null;
    } else if (holder) {
      openingHere = true;
      openingHeld = follow(holder, opening.transaction, true);
      // The row stays at its own amount.
      if (openingHeld) openingAmount = holder.amount || null;
    } else {
      // The sync holds it (`missing-row`) while another device's rows, or
      // the opening it wrote, have not reached this one.
      openingWaits = opening.actualTransactionId !== null || unsynced;
    }
  }
  const sum = (transactions: readonly PlannedTransaction[]) =>
    transactions.reduce((total, t) => total + t.amount, 0);
  const posted = adds.filter(t => !t.pending);
  return {
    summary: summarize(adds, openingAmount),
    overlaps,
    bankSync: await isOnActualBankSync(account),
    already,
    alsoHere,
    ownRowsOutside: own.filter(row => !inOverlaps.has(row.id)).length,
    balances: {
      // The opening is the bank's balance less the posted rows from the
      // start date.
      bank:
        opening === undefined
          ? null
          : opening.transaction.amount +
            sum(
              preview.upserts.map(u => u.transaction).filter(t => !t.pending),
            ),
      account: totals?.posted ?? 0,
      adds: sum(posted),
      follows,
      amountsChanged,
      pending:
        (totals?.pending ?? 0) + sum(adds) - sum(posted) + pendingFollows,
    },
    openingWaits,
    openingHere,
    openingHeld,
  };
}

type CandidateQuery = {
  id: string;
  date: number;
  amount: number;
  imported_id: string | null;
  reconciled: 0 | 1 | null;
  is_parent: 0 | 1 | null;
  transfer_id: string | null;
  payee_name: string | null;
  pending: 0 | 1 | null;
};

/**
 * The planned rows the sync would add to the budget: not yet written (by
 * this device or another), and with no row, live or deleted, holding their
 * import ID. Only these can meet rows already in the account.
 */
export async function plannedAdds(
  upserts: LedgerPlan['upserts'],
): Promise<PlannedTransaction[]> {
  const adds: PlannedTransaction[] = [];
  for (const { actualTransactionId, transaction } of upserts) {
    if (actualTransactionId !== null) continue;
    const held = await db.first<{ id: string }>(
      'SELECT id FROM v_transactions_internal WHERE imported_id = ?',
      [transaction.imported_id],
    );
    if (!held) adds.push(transaction);
  }
  return adds;
}

function toRow(row: CandidateQuery): OverlapRow {
  return {
    id: row.id,
    date: db.fromDateRepr(row.date),
    amount: row.amount,
    payee: row.payee_name ?? null,
    importedId: row.imported_id,
    split: !!row.is_parent,
    pending: !!row.pending,
  };
}

/** Why one row cannot take the bank's row, if it cannot. */
function reasonsFor(row: CandidateQuery): HeldReason[] {
  return byRestriction([
    ...(row.reconciled ? (['reconciled'] as const) : []),
    ...(row.transfer_id ? (['transfer'] as const) : []),
    ...(row.is_parent ? (['split'] as const) : []),
  ]);
}

function isBigMoney(importedId: string | null) {
  return importedId?.startsWith('big-money:') ?? false;
}

/**
 * The planned rows that meet rows already in the budget account, each with
 * its kind. Reads only. `account` null is a new account, which holds nothing.
 */
export async function findOverlaps(
  account: string | null,
  planned: readonly PlannedTransaction[],
): Promise<Overlap[]> {
  if (account === null || planned.length === 0) return [];
  const overlaps = await sortOverlaps(account, planned);
  if (!(await isOnActualBankSync(account))) return overlaps;
  return overlaps.map(overlap => ({
    ...overlap,
    kind: 'held',
    reasons: byRestriction(['actual-bank-sync', ...(overlap.reasons ?? [])]),
  }));
}

async function sortOverlaps(
  account: string,
  planned: readonly PlannedTransaction[],
): Promise<Overlap[]> {
  const overlaps: Overlap[] = [];

  // What Actual's import does with each row, the way the sync calls it.
  const { transactionsStep3 } = await matchTransactions(
    account,
    planned.map(t => ({
      account,
      date: t.date,
      amount: t.amount,
      imported_id: t.imported_id,
      imported_payee: t.imported_payee,
      payee_name: t.imported_payee,
      cleared: !t.pending,
      pending: t.pending,
    })),
    { reimportDeleted: false, matchSplitChildren: false },
  );
  const taken = new Set<string>();
  const unmatched: PlannedTransaction[] = [];
  for (const [i, { match }] of transactionsStep3.entries()) {
    const transaction = planned[i];
    if (!match) {
      unmatched.push(transaction);
      continue;
    }
    // Read back from the view, which the match's type does not describe.
    const found = await db.first<CandidateQuery>(
      `SELECT t.id, t.date, t.amount, t.imported_id, t.reconciled, t.is_parent,
              t.transfer_id, t.pending, p.name AS payee_name
         FROM v_transactions_internal t
         LEFT JOIN payees p ON p.id = t.payee
        WHERE t.id = ?`,
      [match.id],
    );
    if (!found) continue;
    // Already in the budget under its own import ID: not an overlap.
    if (found.imported_id === transaction.imported_id) continue;
    taken.add(found.id);
    const rows = [toRow(found)];
    if (found.reconciled) {
      overlaps.push({
        kind: 'held',
        reasons: reasonsFor(found),
        transaction,
        rows,
      });
    } else {
      overlaps.push({ kind: 'merges', transaction, rows });
    }
  }
  if (unmatched.length === 0) return overlaps;

  // Rows another source imported (a file, Actual's bank sync), which
  // Actual's import never merges.
  const dates = unmatched.map(t => t.date).sort();
  const others = (
    await db.all<CandidateQuery>(
      `SELECT t.id, t.date, t.amount, t.imported_id, t.reconciled, t.is_parent,
              t.transfer_id, t.pending, p.name AS payee_name
         FROM v_transactions_internal t
         LEFT JOIN payees p ON p.id = t.payee
        WHERE t.account = ? AND t.tombstone = 0 AND t.is_child = 0
          AND t.imported_id IS NOT NULL AND t.imported_id NOT LIKE 'big-money:%'
          AND t.date >= ? AND t.date <= ?`,
      [
        account,
        db.toDateRepr(subDays(dates[0], MATCH_WINDOW_DAYS)),
        db.toDateRepr(addDays(dates[dates.length - 1], MATCH_WINDOW_DAYS)),
      ],
    )
  ).filter(row => !taken.has(row.id));

  function fits(row: CandidateQuery, transaction: PlannedTransaction) {
    const date = db.fromDateRepr(row.date);
    return (
      row.amount === transaction.amount &&
      date >= subDays(transaction.date, MATCH_WINDOW_DAYS) &&
      date <= addDays(transaction.date, MATCH_WINDOW_DAYS)
    );
  }
  const eligible = (row: CandidateQuery) =>
    !row.reconciled && !row.is_parent && !row.transfer_id;
  const fitting = new Map(
    unmatched.map(t => [t, others.filter(row => fits(row, t))] as const),
  );
  // How many planned rows each eligible row fits.
  const claims = new Map<string, number>();
  for (const rows of fitting.values()) {
    for (const row of rows.filter(eligible)) {
      claims.set(row.id, (claims.get(row.id) ?? 0) + 1);
    }
  }
  for (const [transaction, rows] of fitting) {
    const open = rows.filter(eligible);
    if (open.length === 0) {
      if (rows.length === 0) continue;
      overlaps.push({
        kind: 'held',
        reasons: byRestriction(rows.flatMap(reasonsFor)),
        transaction,
        rows: rows.map(toRow),
      });
    } else if (open.length === 1 && claims.get(open[0].id) === 1) {
      overlaps.push({ kind: 'adopt', transaction, rows: [toRow(open[0])] });
    } else {
      overlaps.push({ kind: 'choose', transaction, rows: open.map(toRow) });
    }
  }
  return overlaps;
}

/** The budget account follows Actual's own bank sync. */
export async function isOnActualBankSync(account: string | null) {
  if (account === null) return false;
  const row = await db.getAccount(account);
  return !!(row?.account_id || row?.account_sync_source);
}

/** A row the user chose to keep for a bank transaction. */
export type Adoption = { importedId: string; rowId: string };

type AdoptQuery = {
  id: string;
  account: string;
  date: number;
  amount: number;
  imported_id: string | null;
  tombstone: 0 | 1 | null;
  is_child: 0 | 1 | null;
  is_parent: 0 | 1 | null;
  reconciled: 0 | 1 | null;
  transfer_id: string | null;
};

/**
 * Gives each chosen row the bank transaction's import ID, so the next sync
 * finds it and changes only what the bank owns (amount, date and status,
 * until it is reconciled). Payee, category, notes and the cleared flag stay
 * the user's.
 *
 * All or none: when any pair no longer holds, nothing is written and those
 * pairs come back as `skipped`. A pair holds when the import ID is one of
 * `planned` (this account's planned rows, as the server plans them after
 * the mapping) and no live row has it yet, and the row is live in this
 * account, not split, reconciled, a transfer or already Big Money's, with
 * the planned amount and a date within the match window. An account on
 * Actual's own bank sync adopts nothing. Call inside one mutation.
 */
export async function adoptRows(
  account: string,
  adoptions: readonly Adoption[],
  planned: readonly PlannedTransaction[],
): Promise<{ adopted: string[]; skipped: string[] }> {
  const bankSync = await isOnActualBankSync(account);
  const byImportedId = new Map(
    planned
      .filter(t => t.account === account)
      .map(t => [t.imported_id, t] as const),
  );
  const skipped: string[] = [];
  const seenRows = new Set<string>();
  const seenIds = new Set<string>();
  for (const { importedId, rowId } of adoptions) {
    const transaction = byImportedId.get(importedId);
    const row = await db.first<AdoptQuery>(
      `SELECT id, account, date, amount, imported_id, tombstone, is_child,
              is_parent, reconciled, transfer_id
         FROM v_transactions_internal WHERE id = ?`,
      [rowId],
    );
    const holder = await db.first<{ id: string }>(
      'SELECT id FROM v_transactions_internal WHERE imported_id = ? AND tombstone = 0',
      [importedId],
    );
    const date = row ? db.fromDateRepr(row.date) : null;
    const usable =
      !bankSync &&
      transaction !== undefined &&
      isBigMoney(importedId) &&
      !seenRows.has(rowId) &&
      !seenIds.has(importedId) &&
      !holder &&
      row !== null &&
      date !== null &&
      !row.tombstone &&
      !row.is_child &&
      !row.is_parent &&
      !row.reconciled &&
      !row.transfer_id &&
      row.account === account &&
      row.amount === transaction.amount &&
      date >= subDays(transaction.date, MATCH_WINDOW_DAYS) &&
      date <= addDays(transaction.date, MATCH_WINDOW_DAYS) &&
      !isBigMoney(row.imported_id);
    seenRows.add(rowId);
    seenIds.add(importedId);
    if (!usable) skipped.push(importedId);
  }
  if (skipped.length > 0) return { adopted: [], skipped };
  for (const { importedId, rowId } of adoptions) {
    await db.updateTransaction({ id: rowId, imported_id: importedId });
  }
  return { adopted: adoptions.map(a => a.importedId), skipped: [] };
}
