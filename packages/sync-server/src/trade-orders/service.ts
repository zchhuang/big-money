import { randomUUID } from 'node:crypto';

import type { TradeOrder } from '@actual-app/core/types/models';

import { FILL_STATUSES, isLikelyExpired, MAX_ORDERS } from './models';
import type { ParsedTradeOrder } from './models';
import type { StoredOrder, TradeOrderRepository } from './repository';

export type TradeOrderServiceOptions = {
  now?: () => Date;
  newId?: () => string;
};

// The trade log for one financial profile: orders the person placed at
// their broker, as they logged them, validated by the router's parsers
// before they reach here. Big Money never places an order. Whether one
// filled is the broker's activity's to say (plan step 8); until then the
// person sets its status by hand, and "likely expired" is worked out on
// each read.
export function createTradeOrderService(
  repository: TradeOrderRepository,
  { now = () => new Date(), newId = randomUUID }: TradeOrderServiceOptions = {},
) {
  function readModel(order: StoredOrder, at: Date): TradeOrder {
    return { ...order, isLikelyExpired: isLikelyExpired(order, at) };
  }

  return {
    /** Every order, the one logged last first. */
    list(): TradeOrder[] {
      const at = now();
      return repository
        .orders()
        .reverse()
        .map(order => readModel(order, at));
    },

    /**
     * Logs a new order (no id) or changes one. A placed order without a
     * time was placed now, or when it was first marked placed. An order a
     * fill has reached keeps the status the fill gave it.
     */
    save(id: string | null, order: ParsedTradeOrder): string {
      return repository.atomic(() => {
        const at = now().toISOString();
        if (id === null) {
          if (repository.count() >= MAX_ORDERS) {
            throw new Error('trade-order-limit');
          }
          const created = newId();
          repository.save(
            created,
            {
              ...order,
              placedAt:
                order.status === 'placed'
                  ? (order.placedAt ?? at)
                  : order.placedAt,
              fillActivityIds: [],
              updatedAt: at,
            },
            at,
          );
          return created;
        }
        const found = repository.order(id);
        if (!found) throw new Error('trade-order-not-found');
        const status = FILL_STATUSES.has(found.status)
          ? found.status
          : order.status;
        repository.save(
          id,
          {
            ...order,
            status,
            placedAt:
              status === 'planned'
                ? null
                : (order.placedAt ??
                  (status === 'placed'
                    ? (found.placedAt ?? at)
                    : found.placedAt)),
            fillActivityIds: found.fillActivityIds,
            updatedAt: at,
          },
          found.createdAt,
        );
        return id;
      });
    },

    /** Removing one already gone is fine. */
    remove(id: string) {
      repository.remove(id);
    },
  };
}
export type TradeOrderService = ReturnType<typeof createTradeOrderService>;
