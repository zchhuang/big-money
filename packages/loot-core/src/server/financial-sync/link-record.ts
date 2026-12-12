import { createPayee } from '#server/accounts/payees';
import * as db from '#server/db';

// What the budget keeps about each transfer link Big Money made
// (docs/big-money/FINANCIAL_DATA.md, Transfers): a synced preference per
// match, written in the same change as the link, so it reaches every device
// with the link and survives a sync reset and a backup. It holds the match's
// revision and each row's payee and category from before the link, so an
// unlink gives them back. Actual's transfer hooks read it too (they keep a
// bank row rather than delete it), so this module depends on the database
// alone.

const PREFIX = 'transfer-link-';

export type SavedRow = { payee: string | null; category: string | null };
export type LinkRecord = {
  revision: number;
  rows: Record<string, SavedRow>;
};

function parse(value: string | null | undefined): LinkRecord | null {
  if (value == null) return null;
  try {
    const record = JSON.parse(value) as Partial<LinkRecord> | null;
    return record &&
      Number.isSafeInteger(record.revision) &&
      typeof record.rows === 'object' &&
      record.rows !== null
      ? (record as LinkRecord)
      : null;
  } catch {
    return null;
  }
}

export async function readLinkRecord(matchId: string) {
  const pref = await db.first<{ value: string | null }>(
    'SELECT value FROM preferences WHERE id = ?',
    [PREFIX + matchId],
  );
  return parse(pref?.value);
}

export async function writeLinkRecord(
  matchId: string,
  record: LinkRecord | null,
) {
  // Synced preferences cannot be deleted (the table has no tombstone); a
  // null value reads as no link.
  await db.update('preferences', {
    id: PREFIX + matchId,
    value: record === null ? null : JSON.stringify(record),
  });
}

async function savedRow(rowId: string): Promise<SavedRow | null> {
  const prefs = await db.all<{ value: string | null }>(
    `SELECT value FROM preferences WHERE id LIKE '${PREFIX}%' AND value LIKE ?`,
    [`%"${rowId}"%`],
  );
  for (const { value } of prefs) {
    const saved = parse(value)?.rows[rowId];
    if (saved) return saved;
  }
  return null;
}

// A bank transaction's row. An opening row (`big-money:opening:`) is not one:
// it is a starting balance, never one side of a transfer.
export function isBankRow(row: { imported_id?: string | null }) {
  return (
    (row.imported_id?.startsWith('big-money:') ?? false) &&
    !row.imported_id?.startsWith('big-money:opening:')
  );
}

/**
 * Puts a bank row back as it was before it was linked: no transfer, and the
 * payee and category it had then. Without a record of them (a link the user
 * made by hand), the bank's description is the payee and there is no
 * category.
 */
export async function restoreBankRow(
  row: { id: string; imported_payee?: string | null },
  saved?: SavedRow | null,
) {
  const before = saved ?? (await savedRow(row.id));
  await db.updateTransaction({
    id: row.id,
    transfer_id: null,
    payee:
      before?.payee ??
      (row.imported_payee ? await createPayee(row.imported_payee) : null),
    category: before?.category ?? null,
  });
}
