// The inbox's routes. Alerts belong to the request's financial profile; read
// and dismissed are the signed-in person's own.
import type { Request, Response } from 'express';
import express from 'express';

import { logUnexpected } from '#logging/errors';
import {
  requireActiveFileMiddleware,
  requireProfileBudgetMiddleware,
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { applyBillReport, parseBillReport } from './bill-reports';
import { applyBudgetReport, parseBudgetReport } from './budget-reports';
import { applyHeldReport, parseHeldReport } from './held-reports';
import { MAX_IDS } from './service';
import type { AlertService } from './service';
import { isSettingsRefusal } from './settings-service';
import type { AlertSettingsService } from './settings-service';

/** The profile's alerts, or null when alerts are off (no vault key). */
export type OpenAlerts = (profileId: string) => AlertService | null;
/** The profile's alert settings, or null when alerts are off. */
export type OpenSettings = (profileId: string) => AlertSettingsService | null;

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
  openSettings: OpenSettings = () => null,
  /** Called with the profile after its settings changed (queues an evaluation). */
  onSettingsChanged?: (profileId: string) => void,
  /** Pushes what a budget's report surfaced to the profile's phones. */
  fanOut?: (profileId: string, surfaced: string[]) => void,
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
    } catch (error) {
      logUnexpected('alerts', error);
      res
        .status(503)
        .send({ status: 'error', reason: 'alerts-invalid-configuration' });
      return undefined;
    }
  }

  // Off is not an error: a server without its vault key raises no alerts.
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
    } catch (error) {
      logUnexpected('alerts', error);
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

  // What the app found in one of the profile's budgets; only it can read them.
  function report<T>(
    path: string,
    parse: (body: unknown, now: number) => T | null,
    apply: (
      alerts: AlertService,
      budgetId: string,
      userId: string,
      report: T,
      now: number,
    ) => string[],
    refusal: string,
  ) {
    router.post(
      path,
      requireActiveFileMiddleware,
      requireProfileBudgetMiddleware,
      (req: Request, res: Response) => {
        const found = parse(req.body, now());
        if (!found) {
          res.status(400).send({ status: 'error', reason: refusal });
          return;
        }
        const alerts = open(res);
        if (alerts === undefined) return;
        if (alerts === null) {
          res.status(503).send({ status: 'error', reason: 'alerts-disabled' });
          return;
        }
        const { profileId, fileId, user_id: userId } = res.locals;
        try {
          const surfaced = apply(alerts, fileId, userId, found, now());
          res.send({ status: 'ok', data: { raised: surfaced.length } });
          if (surfaced.length === 0) return;
          try {
            fanOut?.(profileId, surfaced);
          } catch (error) {
            // The inbox has them anyway.
            logUnexpected('alerts', error);
          }
        } catch (error) {
          logUnexpected('alerts', error);
          res.status(500).send({ status: 'error', reason: 'alerts-unsaved' });
        }
      },
    );
  }
  report(
    '/budget',
    parseBudgetReport,
    applyBudgetReport,
    'invalid-budget-report',
  );
  report('/bills', parseBillReport, applyBillReport, 'invalid-bill-report');
  report('/held', parseHeldReport, applyHeldReport, 'invalid-held-report');

  function settingsFor(res: Response) {
    let settings: AlertSettingsService | null;
    try {
      settings = openSettings(res.locals.profileId);
    } catch (error) {
      logUnexpected('alerts', error);
      res
        .status(503)
        .send({ status: 'error', reason: 'alerts-invalid-configuration' });
      return null;
    }
    if (!settings) {
      res.status(503).send({ status: 'error', reason: 'alerts-disabled' });
      return null;
    }
    return settings;
  }

  // What the profile is told, and how this person is reached.
  router.get('/settings', (_req, res) => {
    const settings = settingsFor(res);
    if (!settings) return;
    try {
      res.send({ status: 'ok', data: settings.read(res.locals.user_id) });
    } catch (error) {
      logUnexpected('alerts', error);
      res
        .status(500)
        .send({ status: 'error', reason: 'alerts-settings-unreadable' });
    }
  });

  // A change is applied whole or not at all; a refusal names its reason.
  router.patch('/settings', (req: Request, res: Response) => {
    const settings = settingsFor(res);
    if (!settings) return;
    try {
      res.send({
        status: 'ok',
        data: settings.change(res.locals.user_id, req.body, now()),
      });
      // New thresholds apply now, not at the next refresh or sweep.
      try {
        onSettingsChanged?.(res.locals.profileId);
      } catch {
        // The hourly sweep evaluates it anyway.
      }
    } catch (error) {
      if (isSettingsRefusal(error)) {
        res.status(400).send({ status: 'error', reason: error.message });
        return;
      }
      logUnexpected('alerts', error);
      res
        .status(500)
        .send({ status: 'error', reason: 'alerts-settings-unsaved' });
    }
  });
  return router;
}
