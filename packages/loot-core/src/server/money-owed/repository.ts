import * as db from '#server/db';
import type { MoneyOwedEntity } from '#types/models';

type DbMoneyOwed = MoneyOwedEntity & { tombstone: 0 | 1 };

function toEntity(row: DbMoneyOwed): MoneyOwedEntity {
  return {
    id: row.id,
    person: row.person,
    amount: row.amount,
    repaid: row.repaid ?? 0,
    repaid_date: row.repaid_date ?? null,
    method: row.method ?? null,
  };
}

/** The records whose transaction still exists. */
export async function listMoneyOwed(): Promise<MoneyOwedEntity[]> {
  const rows = await db.all<DbMoneyOwed>(
    `SELECT m.* FROM money_owed m
       JOIN transactions t ON t.id = m.id AND t.tombstone = 0
     WHERE m.tombstone = 0`,
  );
  return rows.map(toEntity);
}

export async function getMoneyOwed(
  id: string,
): Promise<MoneyOwedEntity | null> {
  const row = await db.first<DbMoneyOwed>(
    `SELECT * FROM money_owed WHERE id = ? AND tombstone = 0`,
    [id],
  );
  return row ? toEntity(row) : null;
}

/** Writes a record, bringing back one that was removed. */
export async function saveMoneyOwed(record: MoneyOwedEntity): Promise<void> {
  const existing = await db.first<Pick<DbMoneyOwed, 'id'>>(
    `SELECT id FROM money_owed WHERE id = ?`,
    [record.id],
  );
  if (existing) {
    await db.update('money_owed', { ...record, tombstone: 0 });
  } else {
    await db.insert('money_owed', record);
  }
}

export async function updateMoneyOwed(
  record: Pick<MoneyOwedEntity, 'id'> & Partial<MoneyOwedEntity>,
): Promise<void> {
  await db.update('money_owed', record);
}

export async function deleteMoneyOwed(id: string): Promise<void> {
  await db.delete_('money_owed', id);
}

/** Whether the transaction exists and has not been deleted. */
export async function hasTransaction(id: string): Promise<boolean> {
  const row = await db.first<{ id: string }>(
    `SELECT id FROM transactions WHERE id = ? AND tombstone = 0`,
    [id],
  );
  return row !== null;
}
