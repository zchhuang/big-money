import type { Request, Response } from 'express';
import express from 'express';

import { getAccountDb } from '#account-db';
import { enqueueEvaluation } from '#alerts/index';
import {
  cancelRefreshes,
  enqueueRefresh,
  scheduleRefresh,
  stopRefreshing,
} from '#connectors/refresh';
import type { Jobs } from '#jobs/index';
import { getServerJobs } from '#jobs/runtime';
import { describeError, logUnexpected } from '#logging/errors';
import { log, logIdOf, withLogContext } from '#logging/logger';
import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import { cancelBackfill, enqueueBackfill } from './backfill';
import { logPlaidCalls } from './call-log';
import { createPlaidClient } from './client';
import { readPlaidConfig } from './config';
import { connectionFreshness, plaidConnections } from './connections';
import { createPlaidService, plaidErrorCode } from './service';
import { createPlaidIngestion } from './source';
import { createPlaidStore } from './store';
import type { RecordKind } from './store';
import { queueWebhookRefresh, receivePlaidWebhook } from './webhook';

const recordKinds: RecordKind[] = [
  'account',
  'transaction',
  'security',
  'holding',
  'investment_transaction',
  'investment_account',
  'activity_window',
  'liability',
  'auth',
  'identity',
];
let runtime: PlaidRuntime | null | undefined;
export type PlaidRuntime = NonNullable<ReturnType<typeof createPlaidRuntime>>;
/** Builds Plaid's client, store and service, or null when Plaid is off. */
export function createPlaidRuntime(env = process.env) {
  const config = readPlaidConfig(env);
  if (!config) return null;
  const client = logPlaidCalls(createPlaidClient(config));
  const store = createPlaidStore(
    getAccountDb().db,
    config.encryptionKey,
    config.environment,
  );
  return {
    config,
    client,
    store,
    service: createPlaidService(
      client,
      store,
      config,
      createPlaidIngestion(getAccountDb().db, config.encryptionKey, store),
    ),
  };
}
/** The server's one Plaid runtime, shared by routes and refresh jobs. */
export function getPlaidRuntime() {
  if (runtime === undefined) runtime = createPlaidRuntime();
  return runtime;
}
const getRuntime = getPlaidRuntime;

function plaidPayload(itemId: string) {
  return { provider: 'plaid', connectionId: itemId };
}
// Link already succeeded or the Item is already removed: a scheduling failure
// must not fail the request. Startup schedules every Item again.
function scheduleQuietly(operation: () => void) {
  try {
    operation();
  } catch (error) {
    logUnexpected('plaid', error);
  }
}
function failure(error: unknown, res: Response) {
  const message = error instanceof Error ? error.message : '';
  const code = plaidErrorCode(error);
  // Never serialize SDK errors: their request config includes Plaid secrets.
  if (
    message === 'plaid-item-needs-new-link' ||
    message === 'plaid-product-not-initialized' ||
    message === 'plaid-consent-required' ||
    message === 'plaid-product-not-supported' ||
    message === 'plaid-token-unreadable'
  ) {
    res.status(409).send({ status: 'error', reason: message });
  } else if (
    message.startsWith('invalid-') ||
    message === 'plaid-product-not-configured'
  ) {
    res.status(400).send({ status: 'error', reason: message });
  } else if (code) {
    res
      .status(502)
      .send({ status: 'error', reason: 'plaid-provider-error', code });
  } else if (
    message === 'plaid-item-not-found' ||
    message === 'plaid-session-not-found'
  ) {
    res.status(404).send({ status: 'error', reason: message });
  } else if (
    message === 'plaid-link-pending' ||
    message === 'plaid-link-exited' ||
    message === 'plaid-sync-conflict'
  ) {
    res.status(409).send({ status: 'error', reason: message });
  } else if (message === 'jobs-not-running') {
    res.status(503).send({ status: 'error', reason: message });
  } else {
    logUnexpected('plaid', error);
    res.status(500).send({ status: 'error', reason: 'plaid-operation-failed' });
  }
}

export function createPlaidWebhookRouter(
  resolveRuntime = getRuntime,
  resolveJobs: () => Jobs | null = getServerJobs,
) {
  const router = express.Router();
  router.post(
    '/',
    express.raw({ type: 'application/json', limit: '256kb' }),
    async (req, res) => {
      try {
        const current = resolveRuntime();
        if (!current) {
          log.warn('plaid.webhook', { outcome: 'off' });
          res.sendStatus(503);
          return;
        }
        const jwt = req.get('Plaid-Verification');
        if (!jwt || !Buffer.isBuffer(req.body)) {
          log.warn('plaid.webhook', { outcome: 'refused' });
          res.sendStatus(401);
          return;
        }
        const event = await receivePlaidWebhook(
          current.client,
          current.store,
          jwt,
          req.body,
        );
        withLogContext(event ? { conn: logIdOf(event.itemId) } : {}, () =>
          log.info('plaid.webhook', {
            outcome: !event ? 'unknown' : event.isNew ? 'new' : 'duplicate',
            type: event?.type,
            code: event?.code,
          }),
        );
        // The event is stored; if queueing fails, the schedule catches up. A
        // non-200 would make Plaid redeliver an event already recorded.
        scheduleQuietly(() => queueWebhookRefresh(resolveJobs(), event));
        // A webhook can change a connection's health without a refresh (a
        // login about to expire): check it for alerts.
        if (event?.isNew) {
          scheduleQuietly(() =>
            enqueueEvaluation(resolveJobs(), event.profileId),
          );
        }
        res.sendStatus(200);
      } catch (error) {
        // Anyone can send one, so a bad signature is no fault of ours.
        const { error: kind, at } = describeError(error);
        log.warn('plaid.webhook', { outcome: 'refused', error: kind, at });
        res.sendStatus(401);
      }
    },
  );
  return router;
}
export const webhookHandlers = createPlaidWebhookRouter();

export function createPlaidRouter(
  resolveRuntime = getRuntime,
  resolveJobs: () => Jobs | null = getServerJobs,
) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/status', (_req, res) => {
    try {
      const current = resolveRuntime();
      res.send({
        status: 'ok',
        data: {
          configured: !!current,
          environment: current?.config.environment ?? null,
          products: current?.config.products ?? [],
          optionalProducts: current?.config.optionalProducts ?? [],
          consentedProducts: current?.config.consentedProducts ?? [],
        },
      });
    } catch {
      res
        .status(503)
        .send({ status: 'error', reason: 'plaid-invalid-configuration' });
    }
  });
  // Bank connections belong to a financial profile, not to a budget, so these
  // routes need a session and a profile but no budget file.
  function route(
    method: 'get' | 'post' | 'delete',
    path: string,
    action: (
      req: Request,
      service: PlaidRuntime['service'],
      profileId: string,
    ) => unknown,
  ) {
    router[method](path, async (req, res) => {
      try {
        const current = resolveRuntime();
        if (!current) {
          res
            .status(503)
            .send({ status: 'error', reason: 'plaid-not-configured' });
          return;
        }
        const itemId = path.startsWith('/items/:id') ? req.params.id : null;
        const data = await withLogContext(
          itemId ? { conn: logIdOf(String(itemId)) } : {},
          async () => action(req, current.service, res.locals.profileId),
        );
        res.send({ status: 'ok', data: data ?? null });
      } catch (error) {
        failure(error, res);
      }
    });
  }
  route('get', '/items', (_req, service, profileId) => service.list(profileId));
  // The Connections screen: each Item with its institution and health.
  route('get', '/connections', (_req, service, profileId) =>
    plaidConnections(
      service.list(profileId),
      resolveJobs(),
      profileId,
      id => service.activityHistory(profileId, id),
      id => service.investmentsState(profileId, id),
    ),
  );
  // The same list for a read-only key: how fresh each one is, and no more.
  route('get', '/freshness', (_req, service, profileId) =>
    plaidConnections(service.list(profileId), resolveJobs(), profileId).map(
      connectionFreshness,
    ),
  );
  // "Refresh now": queues the same job the schedule runs, or joins it.
  route('post', '/items/:id/refresh', (req, service, profileId) => {
    const itemId = String(req.params.id);
    service.item(profileId, itemId);
    const jobs = resolveJobs();
    if (!jobs) throw new Error('jobs-not-running');
    return enqueueRefresh(jobs, profileId, plaidPayload(itemId));
  });
  // "Load history": reads investment activity back two years, in the
  // background. Joins a load already queued or running.
  route('post', '/items/:id/history', (req, service, profileId) => {
    const itemId = String(req.params.id);
    service.item(profileId, itemId);
    if (!service.activityHistory(profileId, itemId)) {
      throw new Error('plaid-product-not-initialized');
    }
    const jobs = resolveJobs();
    if (!jobs) throw new Error('jobs-not-running');
    return enqueueBackfill(jobs, profileId, itemId);
  });
  // "Add investments": the first holdings read adds the product to the
  // Item, then a refresh collects the rest.
  route('post', '/items/:id/investments', async (req, service, profileId) => {
    const itemId = String(req.params.id);
    const result = await service.addInvestments(profileId, itemId);
    const jobs = resolveJobs();
    if (jobs) {
      scheduleQuietly(() =>
        enqueueRefresh(jobs, profileId, plaidPayload(itemId), {
          rerunIfRunning: true,
        }),
      );
    }
    return result;
  });
  route('post', '/link', (req, service, profileId) => {
    const itemId: unknown = req.body?.itemId;
    if (
      itemId !== undefined &&
      (typeof itemId !== 'string' || itemId.length > 200)
    ) {
      throw new Error('invalid-item-id');
    }
    const product: unknown = req.body?.product;
    if (product !== undefined && typeof product !== 'string') {
      throw new Error('invalid-product');
    }
    return service.createLink(
      profileId,
      typeof itemId === 'string' ? itemId : undefined,
      typeof product === 'string' ? product : undefined,
    );
  });
  route('post', '/sessions/:id/complete', async (req, service, profileId) => {
    const result = await service.complete(profileId, String(req.params.id));
    withLogContext({ conn: logIdOf(result.itemId) }, () =>
      log.info('bank.linked', {}),
    );
    const jobs = resolveJobs();
    if (jobs) {
      scheduleQuietly(() => {
        const payload = plaidPayload(result.itemId);
        scheduleRefresh(jobs, profileId, payload);
        // Collect now rather than at the next run. After re-authorization a
        // run that started before it must run again, not be joined.
        enqueueRefresh(jobs, profileId, payload, { rerunIfRunning: true });
      });
    }
    return result;
  });
  route('post', '/items/:id/accounts', (req, service, profileId) =>
    service.refreshAccounts(profileId, String(req.params.id)),
  );
  route('post', '/items/:id/transactions', (req, service, profileId) =>
    service.syncTransactions(profileId, String(req.params.id)),
  );
  route('post', '/items/:id/snapshot/:product', (req, service, profileId) => {
    const product = req.params.product;
    if (
      product !== 'investments' &&
      product !== 'liabilities' &&
      product !== 'auth' &&
      product !== 'identity'
    ) {
      throw new Error('invalid-product');
    }
    return service.snapshot(profileId, String(req.params.id), product);
  });
  route(
    'post',
    '/items/:id/investment-transactions',
    (req, service, profileId) => {
      const start: unknown = req.body?.startDate;
      const end: unknown = req.body?.endDate;
      function date(value: unknown): value is string {
        return (
          typeof value === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(value) &&
          !Number.isNaN(Date.parse(value)) &&
          new Date(value).toISOString().slice(0, 10) === value
        );
      }
      if (!date(start) || !date(end) || start > end) {
        throw new Error('invalid-date-range');
      }
      return service.investmentTransactions(
        profileId,
        String(req.params.id),
        start,
        end,
      );
    },
  );
  route('get', '/items/:id/records/:kind', (req, service, profileId) => {
    const kind = recordKinds.find(kind => kind === req.params.kind);
    const limit = Number(req.query.limit ?? 100);
    const offset = Number(req.query.offset ?? 0);
    if (
      !kind ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      throw new Error('invalid-record-query');
    }
    return service.records(
      profileId,
      String(req.params.id),
      kind,
      limit,
      offset,
    );
  });
  route('delete', '/items/:id', async (req, service, profileId) => {
    const itemId = String(req.params.id);
    const jobs = resolveJobs();
    const payload = plaidPayload(itemId);
    // Cancel first: a running refresh holds the Item lock that removal waits
    // on. The schedule goes only once removal succeeded.
    if (jobs) {
      scheduleQuietly(() => cancelRefreshes(jobs, profileId, payload));
      scheduleQuietly(() => cancelBackfill(jobs, profileId, itemId));
    }
    await service.remove(profileId, itemId);
    log.info('bank.removed', {});
    if (jobs) {
      scheduleQuietly(() => stopRefreshing(jobs, profileId, payload));
      // Its alert resolves: the connection is gone.
      scheduleQuietly(() => enqueueEvaluation(jobs, profileId));
    }
  });
  return router;
}
export const handlers = createPlaidRouter();
