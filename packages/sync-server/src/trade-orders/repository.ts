import type { TradeOrderStatus } from '@actual-app/core/types/models';
import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';

import type { ParsedTradeOrder } from './models';

/** What is sealed for an order: everything but its ID and when it was logged. */
export type OrderPayload = Omit<ParsedTradeOrder, 'status'> & {
  status: TradeOrderStatus;
  /** The investment activity that filled it; empty until fills are matched. */
  fillActivityIds: string[];
  updatedAt: string;
};

export type StoredOrder = OrderPayload & { id: string; createdAt: string };

type OrderRow = { id: string; created_at: string; payload: string };

// SQL and encryption for the trade log, scoped to one financial profile.
// The AAD names the profile, the record kind and its ID, so a sealed order
// moved to another row or profile does not open. The service owns every
// decision and runs these inside `atomic`.
export function createTradeOrderRepository(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  const context = (id: string) =>
    JSON.stringify(['trade-orders-profile-v1', profileId, 'order', id]);
  function orderOf(row: OrderRow): StoredOrder {
    return {
      // Only this repository writes these authenticated, encrypted records.
      ...(vault.open(row.payload, context(row.id)) as OrderPayload),
      id: row.id,
      createdAt: row.created_at,
    };
  }

  return {
    atomic<T>(work: () => T): T {
      return db.transaction(work)();
    },
    /** Oldest first. */
    orders(): StoredOrder[] {
      return db
        .prepare<[string], OrderRow>(
          'SELECT id,created_at,payload FROM trade_orders WHERE profile_id=? ORDER BY created_at,rowid',
        )
        .all(profileId)
        .map(orderOf);
    },
    order(id: string): StoredOrder | null {
      const row = db
        .prepare<[string, string], OrderRow>(
          'SELECT id,created_at,payload FROM trade_orders WHERE profile_id=? AND id=?',
        )
        .get(profileId, id);
      return row ? orderOf(row) : null;
    },
    count(): number {
      return (
        db
          .prepare<[string], { count: number }>(
            'SELECT COUNT(*) AS count FROM trade_orders WHERE profile_id=?',
          )
          .get(profileId)?.count ?? 0
      );
    },
    save(id: string, payload: OrderPayload, createdAt: string) {
      db.prepare(
        `INSERT INTO trade_orders(profile_id,id,created_at,payload) VALUES (?,?,?,?)
         ON CONFLICT(profile_id,id) DO UPDATE SET payload=excluded.payload`,
      ).run(profileId, id, createdAt, vault.seal(payload, context(id)));
    },
    remove(id: string): boolean {
      return (
        db
          .prepare('DELETE FROM trade_orders WHERE profile_id=? AND id=?')
          .run(profileId, id).changes > 0
      );
    },
  };
}
export type TradeOrderRepository = ReturnType<
  typeof createTradeOrderRepository
>;
