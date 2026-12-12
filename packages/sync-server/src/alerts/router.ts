// The inbox's routes. Alerts belong to the request's financial profile; read
// and dismissed are the signed-in person's own.
import type { Request, Response } from 'express';
import express from 'express';

import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { MAX_IDS } from './service';
import type { AlertService } from './service';

/** The profile's alerts, or null when alerts are off (Plaid unset). */
export type OpenAlerts = (profileId: string) => AlertService | null;

const ID = /^[\x21-\x7e]{1,100}$/;

function parseIds(body: unknown): string[] | null {
  if (typeof body !== 'object' || body === null || !('ids' in body)) {
    return null;
  }
  const ids: unknown = body.ids;
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > MAX_IDS ||
    !ids.every((id): id is string => typeof id === 'string' && ID.test(id))
  ) {
    return null;
  }
  return ids;
}

export function createAlertsRouter(
  openAlerts: OpenAlerts,
  now: () => number = Date.now,
) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function open(res: Response) {
    try {
      return openAlerts(res.locals.profileId);
    } catch {
      res
        .status(503)
        .send({ status: 'error', reason: 'alerts-invalid-configuration' });
      return undefined;
    }
  }

  // Off is not an error: a server without Plaid has nothing to alert on.
  router.get('/', (_req, res) => {
    const alerts = open(res);
    if (alerts === undefined) return;
    try {
      res.send({
        status: 'ok',
        data: alerts
          ? { enabled: true, ...alerts.list(res.locals.user_id, now()) }
          : { enabled: false, alerts: [], unread: 0 },
      });
    } catch {
      res.status(500).send({ status: 'error', reason: 'alerts-unreadable' });
    }
  });

  function mark(path: string, action: 'markRead' | 'dismiss') {
    router.post(path, (req: Request, res: Response) => {
      const ids = parseIds(req.body);
      if (!ids) {
        res.status(400).send({ status: 'error', reason: 'invalid-alert-ids' });
        return;
      }
      const alerts = open(res);
      if (alerts === undefined) return;
      if (alerts === null) {
        res.status(503).send({ status: 'error', reason: 'alerts-disabled' });
        return;
      }
      const updated = alerts[action](res.locals.user_id, ids, now());
      res.send({ status: 'ok', data: { updated } });
    });
  }
  mark('/read', 'markRead');
  mark('/dismiss', 'dismiss');
  return router;
}
