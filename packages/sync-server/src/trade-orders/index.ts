import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';

import { createTradeOrderRepository } from './repository';
import { createTradeOrderService } from './service';
import type { TradeOrderServiceOptions } from './service';

export { createTradeOrdersRouter } from './router';
export type { OpenTradeOrders } from './router';

// Composition entry point for one financial profile's trade log. Build it
// only for a profile the caller is a member of (requireProfileMiddleware).
export function createTradeOrders(
  db: Database.Database,
  vault: Vault,
  profileId: string,
  options: TradeOrderServiceOptions = {},
) {
  return createTradeOrderService(
    createTradeOrderRepository(db, vault, profileId),
    options,
  );
}
