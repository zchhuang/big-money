// The trade log (W5): calls to the sync server's /trade-orders routes. The
// orders belong to the signed-in person's financial profile, not to a
// budget, so only the session token is sent. Big Money never places one.
import * as asyncStorage from '#platform/server/asyncStorage';
import { createApp } from '#server/app';
import { PostError } from '#server/errors';
import { post } from '#server/post';
import { getServer } from '#server/server-config';
import type { TradeOrder, TradeOrderDraft } from '#types/models';

type Result<T> = { data: T } | { error: string };

async function call<T>(path: string, body: object = {}): Promise<Result<T>> {
  const token = await asyncStorage.getItem('user-token');
  if (!token) return { error: 'unauthorized' };
  const server = getServer();
  if (!server) return { error: 'no-server' };
  try {
    const data: T = await post(
      `${server.BASE_SERVER}/trade-orders${path}`,
      body,
      { 'X-ACTUAL-TOKEN': token },
    );
    return { data };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
}

/** Every logged order, the one logged last first. */
async function getTradeOrders() {
  return call<TradeOrder[]>('/list');
}

/** Logs an order (no id) or changes one. */
async function saveTradeOrder({
  id,
  order,
}: {
  id?: string;
  order: TradeOrderDraft;
}) {
  return call<{ id: string }>('/save', { id: id ?? null, order });
}

async function removeTradeOrder({ id }: { id: string }) {
  return call<null>('/remove', { id });
}

export type TradeOrderHandlers = {
  'trade-orders-get': typeof getTradeOrders;
  'trade-order-save': typeof saveTradeOrder;
  'trade-order-remove': typeof removeTradeOrder;
};

export const app = createApp<TradeOrderHandlers>();
app.method('trade-orders-get', getTradeOrders);
app.method('trade-order-save', saveTradeOrder);
app.method('trade-order-remove', removeTradeOrder);
