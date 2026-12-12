import * as db from '#server/db';
import { fromDateRepr } from '#server/models';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanTransfer,
  LedgerPlanTransferSide,
  TransferReviewEntry,
} from '#types/models';

import { readLinkRecord, restoreBankRow, writeLinkRecord } from './link-record';
import type { LinkRecord } from './link-record';

// Transfers between the user's own accounts in the budget
// (docs/big-money/FINANCIAL_DATA.md, Transfers). The server matches the two
// bank transactions; here the two rows are linked the way "Make transfer"
// does, unlinked again when the match no longer stands, and a link the user
// undid is reported so the server never makes it again.
//
// The coordinator never unlinks rows it did not link: a transfer the user
// made by hand stays as the user made it.
//
// Writes go straight to the rows, as Actual's own transfer code does, never
// through its transfer hooks. Those hooks, when the user undoes or deletes
// one side, keep a bank row on the other side and give it back its payee and
// category (`link-record.ts`) rather than delete it.

export type TransferReport = NonNullable<
  LedgerAcknowledgement['transfers']
>[number];

export type TransferHeldReason =
  /**
   * Another device linked them; this copy has not received it yet. Held for
   * `LINK_WAIT_MS` from the link's report, then linked here.
   */
  | 'link-on-its-way'
  /** A row is not in the budget, or the user deleted it. */
  | 'row-missing'
  /** A row is reconciled; its payee and category are the user's. */
  | 'reconciled'
  /** A row is split. */
  | 'split'
  /** A row is a transfer with another row already. */
  | 'linked-elsewhere'
  /** A row has a category, so an automatic link waits for review (D3). */
  | 'categorized'
  /** Two live rows carry a wallet row's import ID (two devices wrote it). */
  | 'duplicate-rows'
  /** The wallet account is closed, deleted or not in this budget. */
  | 'account-unavailable';

export type TransferResult = {
  linked: number;
  unlinked: number;
  /** Links the user undid in the budget, now reported to the server. */
  undoneByUser: number;
  held: Array<{ matchId: string; reason: TransferHeldReason }>;
};

type TransferRow = {
  id: string;
  account: string;
  imported_id: string | null;
  imported_payee: string | null;
  transfer_id: string | null;
  payee: string | null;
  category: string | null;
  date: number;
  amount: number;
  reconciled: boolean;
  tombstone: boolean;
  is_parent: boolean;
};
type RowQuery = Omit<TransferRow, 'reconciled' | 'tombstone' | 'is_parent'> & {
  reconciled: 0 | 1 | null;
  tombstone: 0 | 1 | null;
  is_parent: 0 | 1 | null;
};
type Pair = { out: TransferRow | null; in: TransferRow | null };

// SQLite limits bound parameters per statement.
const CHUNK = 400;

async function readRows(sides: readonly LedgerPlanTransferSide[]) {
  const found = new Map<string, TransferRow>();
  async function select(column: 'id' | 'imported_id', values: string[]) {
    for (let i = 0; i < values.length; i += CHUNK) {
      const chunk = values.slice(i, i + CHUNK);
      const rows = await db.all<RowQuery>(
        `SELECT id, account, imported_id, imported_payee, transfer_id, payee, category, date, amount,
                reconciled, tombstone, is_parent
           FROM v_transactions_internal
          WHERE is_child = 0 AND ${column} IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      for (const row of rows) {
        found.set(row.id, {
          ...row,
          reconciled: row.reconciled === 1,
          tombstone: row.tombstone === 1,
          is_parent: row.is_parent === 1,
        });
      }
    }
  }
  await select(
    'id',
    sides.flatMap(s => (s.actualTransactionId ? [s.actualTransactionId] : [])),
  );
  await select(
    'imported_id',
    sides.map(s => s.importedId),
  );
  return [...found.values()];
}

// The row holding one side: the one the server was told about, else a live
// row with its import ID, else a deleted one.
function rowOf(side: LedgerPlanTransferSide, rows: readonly TransferRow[]) {
  return (
    rows.find(r => r.id === side.actualTransactionId) ??
    rows.find(r => r.imported_id === side.importedId && !r.tombstone) ??
    rows.find(r => r.imported_id === side.importedId) ??
    null
  );
}
function pairOf(
  entry: { out: LedgerPlanTransferSide; in: LedgerPlanTransferSide },
  rows: readonly TransferRow[],
): Pair {
  return { out: rowOf(entry.out, rows), in: rowOf(entry.in, rows) };
}
function areLinked({ out, in: inflow }: Pair) {
  return (
    !!out &&
    !!inflow &&
    !out.tombstone &&
    !inflow.tombstone &&
    out.transfer_id === inflow.id &&
    inflow.transfer_id === out.id
  );
}

// How long a device waits for a link another device of the budget reported
// before making it itself: that device may never sync its changes (it was
// lost, or a backup from before the link was restored). Linking twice writes
// the same values, so the late arrival changes nothing.
export const LINK_WAIT_MS = 2 * 24 * 60 * 60 * 1000;
export function waiting(entry: LedgerPlanTransfer) {
  return (
    entry.linkedHere &&
    entry.linkedAt !== null &&
    Date.now() - Date.parse(entry.linkedAt) < LINK_WAIT_MS
  );
}

// Links the two rows and records what they were before, in one change.
async function link(
  matchId: string,
  revision: number,
  out: TransferRow,
  inflow: TransferRow,
) {
  async function transferPayee(account: string) {
    return (
      await db.first<{ id: string }>(
        'SELECT id FROM payees WHERE transfer_acct = ? AND tombstone = 0',
        [account],
      )
    )?.id;
  }
  const budgetTypes = await db.all<{ id: string; offbudget: 0 | 1 }>(
    'SELECT id, offbudget FROM accounts WHERE id IN (?, ?)',
    [out.account, inflow.account],
  );
  const offBudget = new Map(budgetTypes.map(a => [a.id, a.offbudget]));
  // As "Make transfer" does: a transfer within the budget, or outside it,
  // has no category; one that crosses its edge keeps its own.
  const clearCategory =
    offBudget.get(out.account) === offBudget.get(inflow.account);
  for (const [row, other] of [
    [out, inflow],
    [inflow, out],
  ]) {
    await db.updateTransaction({
      id: row.id,
      payee: await transferPayee(other.account),
      transfer_id: other.id,
      ...(clearCategory ? { category: null } : {}),
    });
  }
  await writeLinkRecord(matchId, {
    revision,
    rows: Object.fromEntries(
      [out, inflow].map(r => [r.id, { payee: r.payee, category: r.category }]),
    ),
  });
}

function sides(plan: LedgerPlan) {
  return [...(plan.transfers ?? []), ...(plan.unlinks ?? [])].flatMap(e => [
    e.out,
    e.in,
  ]);
}

/**
 * Undoes what this budget linked for a match: each live row still pointing at
 * the other gets back its payee and category from before. A row the user has
 * since put in another transfer, or deleted, is left as it is. Returns
 * whether a link was undone.
 */
async function undo(pair: Pair, record: LinkRecord) {
  const { out, in: inflow } = pair;
  if (!out || !inflow) return false;
  let undone = false;
  for (const [row, other] of [
    [out, inflow],
    [inflow, out],
  ]) {
    if (!row.tombstone && row.transfer_id === other.id) {
      await restoreBankRow(row, record.rows[row.id]);
      undone = true;
    }
  }
  return undone;
}

/**
 * Before the bank rows are written: undo links that no longer stand, and
 * notice links the user undid. Returns the matches it settled, which
 * `linkTransfers` leaves alone.
 */
export async function undoTransfers(plan: LedgerPlan) {
  const reports: TransferReport[] = [];
  const held: TransferResult['held'] = [];
  const settled = new Set<string>();
  let unlinked = 0;
  let undoneByUser = 0;
  const rows = await readRows(sides(plan));

  for (const unlink of plan.unlinks ?? []) {
    const report = {
      matchId: unlink.matchId,
      revision: unlink.revision,
      outcome: 'unlinked' as const,
    };
    const record = await readLinkRecord(unlink.matchId);
    if (record) {
      if (await undo(pairOf(unlink, rows), record)) unlinked++;
      await writeLinkRecord(unlink.matchId, null);
      reports.push(report);
    } else if (unlink.linkedHere) {
      // A device of this budget linked it, and this copy has not received
      // the link: reporting it undone now would leave it linked when it
      // arrives. Held for as long as that takes (no time limit, unlike a
      // link): the server lists it until a device that has the link undoes
      // it.
      held.push({ matchId: unlink.matchId, reason: 'link-on-its-way' });
    } else {
      // Nothing of this budget's is linked: a link the user made by hand
      // between these rows is theirs to keep.
      reports.push(report);
    }
  }

  for (const transfer of plan.transfers ?? []) {
    const record = await readLinkRecord(transfer.matchId);
    if (record?.revision !== transfer.revision) continue;
    const pair = pairOf(transfer, rows);
    if (areLinked(pair) || !pair.out || !pair.in) continue;
    // The user undid the link this budget made, or deleted a side (Actual's
    // hooks kept the other bank row and gave back its payee and category).
    await undo(pair, record);
    await writeLinkRecord(transfer.matchId, null);
    undoneByUser++;
    settled.add(transfer.matchId);
    reports.push({
      matchId: transfer.matchId,
      revision: transfer.revision,
      outcome: 'unlinked-by-user',
    });
  }
  return { reports, held, settled, unlinked, undoneByUser };
}

/**
 * After the bank rows are written: link each listed transfer whose two rows
 * are here and free, and report the links that stand.
 */
export async function linkTransfers(
  plan: LedgerPlan,
  settled: ReadonlySet<string>,
  // Funding matches whose wallet rows were not written (wallet-rows.ts),
  // with why; and those this budget took apart itself at this revision,
  // which wait for no other device.
  walletHolds: ReadonlyMap<string, TransferHeldReason> = new Map(),
  resumed: ReadonlySet<string> = new Set(),
) {
  const reports: TransferReport[] = [];
  const held: TransferResult['held'] = [];
  let linked = 0;
  const rows = await readRows(sides(plan));

  for (const transfer of plan.transfers ?? []) {
    if (settled.has(transfer.matchId)) continue;
    const walletHold = walletHolds.get(transfer.matchId);
    if (walletHold) {
      held.push({ matchId: transfer.matchId, reason: walletHold });
      continue;
    }
    const pair = pairOf(transfer, rows);
    const report = {
      matchId: transfer.matchId,
      revision: transfer.revision,
      outcome: 'linked' as const,
    };
    const record = await readLinkRecord(transfer.matchId);
    if (
      areLinked(pair) &&
      record &&
      record.revision !== transfer.revision &&
      transfer.decidedBy === 'automatic' &&
      Object.values(record.rows).some(row => row.category) &&
      // Reconciled since the link: the user settled the rows as they are.
      !pair.out?.reconciled &&
      !pair.in?.reconciled
    ) {
      // The user linked it over a category ("Link anyway") and then took
      // that back: an automatic link with a category waits for review, so
      // the rows get back what they had. Reported, so the server knows no
      // device of this budget holds the link at this revision.
      await undo(pair, record);
      await writeLinkRecord(transfer.matchId, null);
      held.push({ matchId: transfer.matchId, reason: 'categorized' });
      reports.push({ ...report, outcome: 'unlinked' });
      continue;
    }
    if (areLinked(pair)) {
      if (record?.revision !== transfer.revision) {
        await writeLinkRecord(transfer.matchId, {
          revision: transfer.revision,
          rows: record?.rows ?? {},
        });
      }
      if (!transfer.linkedHere) reports.push(report);
      continue;
    }
    const reason =
      record?.revision !== transfer.revision &&
      waiting(transfer) &&
      !resumed.has(transfer.matchId)
        ? 'link-on-its-way'
        : heldReason(transfer, pair);
    if (reason) {
      held.push({ matchId: transfer.matchId, reason });
      continue;
    }
    await link(
      transfer.matchId,
      transfer.revision,
      pair.out as TransferRow,
      pair.in as TransferRow,
    );
    linked++;
    reports.push(report);
  }
  return { reports, held, linked };
}

function heldReason(
  transfer: Pick<LedgerPlanTransfer, 'decidedBy'>,
  pair: Pair,
): TransferHeldReason | null {
  const rows = [pair.out, pair.in];
  if (rows.some(r => !r || r.tombstone)) return 'row-missing';
  const [out, inflow] = rows as TransferRow[];
  if (out.reconciled || inflow.reconciled) return 'reconciled';
  if (out.is_parent || inflow.is_parent) return 'split';
  if (out.transfer_id || inflow.transfer_id) return 'linked-elsewhere';
  if (transfer.decidedBy === 'automatic' && (out.category || inflow.category)) {
    return 'categorized';
  }
  return null;
}

/**
 * The rows of these that are linked as a transfer with a bank row. Their
 * bank updates skip Actual's transfer hooks, which would copy the change onto
 * the other bank row (its amount, payee and notes); the other row follows its
 * own bank transaction.
 */
export async function linkedToBankRows(ids: readonly string[]) {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const rows = await db.all<{ id: string }>(
      `SELECT t.id
         FROM v_transactions_internal t
         JOIN v_transactions_internal p ON p.id = t.transfer_id
        WHERE t.id IN (${chunk.map(() => '?').join(',')})
          AND p.imported_id LIKE 'big-money:%'
          AND p.imported_id NOT LIKE 'big-money:opening:%'`,
      chunk,
    );
    for (const { id } of rows) found.add(id);
  }
  return found;
}

export type TransferReviewRow = {
  id: string;
  account: string;
  /** YYYY-MM-DD. */
  date: string;
  amount: number;
  description: string | null;
  category: string | null;
};
export type TransferReviewState =
  /** Waits for the user: link, or not a transfer. */
  | { kind: 'proposed' }
  /** An automatic link this budget made. */
  | { kind: 'linked' }
  /** An automatic link this budget could not make. */
  | { kind: 'held'; reason: TransferHeldReason }
  /** Both rows sit in one budget account, so they cannot be a transfer (D4). */
  | { kind: 'same-account' };
export type TransferReviewItem = {
  entry: TransferReviewEntry;
  state: TransferReviewState;
  out: TransferReviewRow;
  /**
   * For a funding match, the wallet payment as the source has it: not a
   * budget row (its `id` is the leg's import ID) until the match is linked.
   */
  in: TransferReviewRow;
  /** A funding match: what kind, and the card's fee in hundredths. */
  funding?: { kind: 'card' | 'unstated'; fee: number };
};

/**
 * What the review queue shows for each of the server's entries, from the
 * rows in this budget. An entry whose rows are not here yet (the next sync
 * adds them) is left out.
 */
function show(row: TransferRow): TransferReviewRow {
  return {
    id: row.id,
    account: row.account,
    date: fromDateRepr(row.date),
    amount: row.amount,
    description: row.imported_payee,
    category: row.category,
  };
}
// The card fee bound, as the server's (financial/transfers/detect.ts): at
// most this percent of the payment, plus a cent.
const CARD_FEE_PERCENT = 3;

export async function reviewTransfers(
  entries: readonly TransferReviewEntry[],
): Promise<TransferReviewItem[]> {
  const rows = await readRows(entries.flatMap(e => [e.out, e.in]));
  const items: TransferReviewItem[] = [];
  for (const entry of entries) {
    if (entry.funding) {
      // A funding match waits for the user while it is proposed (the
      // server lists no other); its wallet side is the payment the server
      // reports.
      const out = rowOf(entry.out, rows);
      if (!out || out.tombstone) continue;
      const { kind, wallet } = entry.funding;
      // A card's fee is the charge as the budget has it less the payment,
      // which is what the link writes: a bank amendment can reach the
      // budget before the server detects again. Past the bound there is no
      // match to show.
      const fee = kind === 'card' ? Math.abs(out.amount) - wallet.amount : 0;
      if (
        kind === 'card' &&
        (fee <= 0 || fee * 100 > wallet.amount * CARD_FEE_PERCENT + 100)
      ) {
        continue;
      }
      items.push({
        entry,
        state: { kind: 'proposed' },
        out: show(out),
        in: {
          id: entry.in.importedId,
          account: entry.in.account,
          date: wallet.date,
          amount: wallet.amount,
          description: wallet.description,
          category: null,
        },
        funding: { kind, fee },
      });
      continue;
    }
    const pair = pairOf(entry, rows);
    const { out, in: inflow } = pair;
    if (!out || !inflow || out.tombstone || inflow.tombstone) continue;
    let state: TransferReviewState;
    if (out.account === inflow.account) {
      // Deleting or categorizing both would change a row the user settled
      // (reconciled) or a split's parent: those hold first.
      state =
        out.reconciled || inflow.reconciled
          ? { kind: 'held', reason: 'reconciled' }
          : out.is_parent || inflow.is_parent
            ? { kind: 'held', reason: 'split' }
            : { kind: 'same-account' };
    } else if (entry.status === 'proposed') {
      state = { kind: 'proposed' };
    } else if (areLinked(pair)) {
      state = { kind: 'linked' };
    } else {
      const record = await readLinkRecord(entry.matchId);
      const reason: TransferHeldReason | null =
        entry.linkedHere && record?.revision !== entry.revision
          ? 'link-on-its-way'
          : heldReason({ decidedBy: 'automatic' }, pair);
      // Nothing holds it: the next sync links it.
      if (!reason) continue;
      state = { kind: 'held', reason };
    }
    items.push({ entry, state, out: show(out), in: show(inflow) });
  }
  return items;
}
