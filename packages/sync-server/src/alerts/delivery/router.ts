// `/alerts/channels` (W10 M3): a person's phones. Each route acts only on
// the signed-in person's own channels in the request's profile. A channel's
// keys are answered once, when made or replaced, and never again.
import express from 'express';
import type { Request, Response } from 'express';

import { isAdmin } from '#account-db';
import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { isDeliveryRefusal } from './service';
import type { DeliveryService } from './service';

/** The profile's delivery, or null when alerts are off. */
export type OpenDelivery = (profileId: string) => DeliveryService | null;

export function createDeliveryRouter(openDelivery: OpenDelivery) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function deliveryFor(res: Response): DeliveryService | null {
    let delivery: DeliveryService | null;
    try {
      delivery = openDelivery(res.locals.profileId);
    } catch {
      res
        .status(503)
        .send({ status: 'error', reason: 'alerts-invalid-configuration' });
      return null;
    }
    if (!delivery) {
      res.status(503).send({ status: 'error', reason: 'alerts-disabled' });
      return null;
    }
    return delivery;
  }

  function refuse(res: Response, error: unknown, failure: string) {
    if (isDeliveryRefusal(error)) {
      res
        .status(error.message === 'channel-not-found' ? 404 : 400)
        .send({ status: 'error', reason: error.message });
      return;
    }
    res.status(500).send({ status: 'error', reason: failure });
  }

  function id(req: Request) {
    return String(req.params.id);
  }

  router.get('/channels', (_req, res) => {
    const delivery = deliveryFor(res);
    if (!delivery) return;
    try {
      res.send({ status: 'ok', data: delivery.list(res.locals.user_id) });
    } catch (error) {
      refuse(res, error, 'alert-channels-unreadable');
    }
  });

  router.post('/channels', (req, res) => {
    const delivery = deliveryFor(res);
    if (!delivery) return;
    const body: unknown = req.body;
    const raw = typeof body === 'object' && body !== null ? body : {};
    try {
      res.send({
        status: 'ok',
        // Only the server owner may send to a Bark server of their own.
        data: delivery.create(res.locals.user_id, raw, {
          allowCustomServer: isAdmin(res.locals.user_id),
        }),
      });
    } catch (error) {
      refuse(res, error, 'alert-channel-unsaved');
    }
  });

  router.post('/channels/:id/key', (req, res) => {
    const delivery = deliveryFor(res);
    if (!delivery) return;
    try {
      res.send({
        status: 'ok',
        data: delivery.regenerateKey(res.locals.user_id, id(req)),
      });
    } catch (error) {
      refuse(res, error, 'alert-channel-unsaved');
    }
  });

  router.post('/channels/:id/test', async (req, res) => {
    const delivery = deliveryFor(res);
    if (!delivery) return;
    try {
      res.send({
        status: 'ok',
        data: await delivery.test(res.locals.user_id, id(req)),
      });
    } catch (error) {
      refuse(res, error, 'alert-channel-test-failed');
    }
  });

  router.delete('/channels/:id', (req, res) => {
    const delivery = deliveryFor(res);
    if (!delivery) return;
    try {
      delivery.remove(res.locals.user_id, id(req));
      res.send({ status: 'ok', data: { removed: true } });
    } catch (error) {
      refuse(res, error, 'alert-channel-unsaved');
    }
  });

  return router;
}
