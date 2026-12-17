// The model layer's routes: the profile's settings, the connection test,
// category suggestions and payee names. A task's own route comes with the feature calling it. Errors carry our
// reasons only, since a caught error could quote a request.
import express from 'express';
import type { Response } from 'express';

import { logUnexpected } from '#logging/errors';
import { log } from '#logging/logger';
import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { readAppReport } from './app-report';
import { isSettingsRefusal } from './settings-service';

import type { Inference } from './index';

/** The profile's model layer, or null without the server's vault key. */
export type OpenInference = (caller: {
  profileId: string;
  userId: string;
}) => Inference | null;

export function createInferenceRouter(openInference: OpenInference) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function inferenceFor(res: Response): Inference | null {
    const inference = openInference({
      profileId: res.locals.profileId,
      userId: res.locals.user_id,
    });
    if (!inference) {
      // The key could not be sealed, so nothing can be set up.
      res.status(503).send({ status: 'error', reason: 'inference-no-key' });
    }
    return inference;
  }

  router.get('/settings', (_req, res) => {
    const inference = inferenceFor(res);
    if (!inference) return;
    try {
      res.send({ status: 'ok', data: inference.settings.read() });
    } catch (error) {
      logUnexpected('inference', error);
      res
        .status(500)
        .send({ status: 'error', reason: 'inference-settings-unreadable' });
    }
  });

  router.patch('/settings', (req, res) => {
    const inference = inferenceFor(res);
    if (!inference) return;
    try {
      res.send({ status: 'ok', data: inference.settings.change(req.body) });
    } catch (error) {
      if (isSettingsRefusal(error)) {
        res
          .status(error.message === 'local-address-owner-only' ? 403 : 400)
          .send({ status: 'error', reason: error.message });
        return;
      }
      logUnexpected('inference', error);
      res
        .status(500)
        .send({ status: 'error', reason: 'inference-settings-unsaved' });
    }
  });

  // A failed test is an answer, not an error: the route worked.
  router.post('/test', async (_req, res) => {
    const inference = inferenceFor(res);
    if (!inference) return;
    try {
      const result = await inference.tasks.runTask('connection-test', null);
      res.send({ status: 'ok', data: result });
    } catch (error) {
      logUnexpected('inference', error);
      res
        .status(500)
        .send({ status: 'error', reason: 'inference-test-failed' });
    }
  });

  // No answer (AI off, a limit, a provider that is down) is a result too.
  router.post('/categorize', async (req, res) => {
    const inference = inferenceFor(res);
    if (!inference) return;
    try {
      const result = await inference.categorize(req.body);
      if (result) {
        res.send({ status: 'ok', data: result });
      } else {
        res
          .status(400)
          .send({ status: 'error', reason: 'invalid-categorize-request' });
      }
    } catch (error) {
      logUnexpected('inference', error);
      res
        .status(500)
        .send({ status: 'error', reason: 'inference-categorize-failed' });
    }
  });

  // For the log only: it stores and changes nothing.
  router.post('/app-report', (req, res) => {
    const report = readAppReport(req.body);
    if (!report) {
      res.status(400).send({ status: 'error', reason: 'invalid-app-report' });
      return;
    }
    const isStopped = report.stopped && report.stopped !== 'off';
    log[isStopped || report.failed ? 'warn' : 'info']('ai.app', report);
    res.send({ status: 'ok', data: null });
  });

  router.post('/suggest-names', async (req, res) => {
    const inference = inferenceFor(res);
    if (!inference) return;
    try {
      const result = await inference.suggestNames(req.body);
      if (result) {
        res.send({ status: 'ok', data: result });
      } else {
        res
          .status(400)
          .send({ status: 'error', reason: 'invalid-suggest-names-request' });
      }
    } catch (error) {
      logUnexpected('inference', error);
      res
        .status(500)
        .send({ status: 'error', reason: 'inference-suggest-names-failed' });
    }
  });

  return router;
}
