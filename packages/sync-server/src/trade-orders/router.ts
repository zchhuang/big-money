import type { Request, Response } from 'express';
import express from 'express';

import { logUnexpected } from '#logging/errors';
import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { parseOrderDraft } from './models';
import type { TradeOrderService } from './service';

// Returns the request's profile's trade log, or null when the server has no
// vault key (orders are sealed with it, like the financial records).
export type OpenTradeOrders = (profileId: string) => TradeOrderService | null;

const statusByReason: Readonly<Record<string, number>> = {
  'trade-order-not-found': 404,
  'trade-order-limit': 409,
};

function failure(error: unknown, res: Response) {
  const reason = error instanceof Error ? error.message : '';
  if (reason.startsWith('invalid-')) {
    res.status(400).send({ status: 'error', reason: reason.split(' ')[0] });
  } else if (statusByReason[reason]) {
    res.status(statusByReason[reason]).send({ status: 'error', reason });
  } else {
    // Never the request: it holds the person's rationale and notes.
    logUnexpected('trade-orders', error);
    res
      .status(500)
      .send({ status: 'error', reason: 'trade-order-operation-failed' });
  }
}

function optionalId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !value || value.length > 64) {
    throw new Error('invalid-trade-order-id');
  }
  return value;
}
function requiredId(value: unknown): string {
  const id = optionalId(value);
  if (id === null) throw new Error('invalid-trade-order-id');
  return id;
}

/**
 * The trade log, for the request's financial profile. Needs no budget: the
 * orders belong to the profile. `/list` changes nothing, so a read-only key
 * may call it (READ_KEY_ROUTES); every other route is shut to keys.
 */
export function createTradeOrdersRouter(openTradeOrders: OpenTradeOrders) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  function route(
    path: string,
    action: (req: Request, orders: TradeOrderService) => unknown,
  ) {
    router.post(path, (req, res) => {
      let orders: TradeOrderService | null;
      try {
        orders = openTradeOrders(res.locals.profileId);
      } catch (error) {
        logUnexpected('trade-orders', error);
        res.status(503).send({
          status: 'error',
          reason: 'trade-orders-invalid-configuration',
        });
        return;
      }
      if (!orders) {
        res
          .status(503)
          .send({ status: 'error', reason: 'trade-orders-not-configured' });
        return;
      }
      try {
        res.send({ status: 'ok', data: action(req, orders) ?? null });
      } catch (error) {
        failure(error, res);
      }
    });
  }

  route('/list', (_req, orders) => orders.list());
  route('/save', (req, orders) => ({
    id: orders.save(optionalId(req.body?.id), parseOrderDraft(req.body?.order)),
  }));
  route('/remove', (req, orders) => orders.remove(requiredId(req.body?.id)));
  return router;
}
