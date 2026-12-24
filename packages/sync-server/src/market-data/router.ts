// The market-data routes: a profile's provider keys, search, quotes and
// daily history. Signed in with a profile; no budget is needed, since the
// data is public. Errors carry our reasons only, never a provider's text.
import express from 'express';
import type { Response } from 'express';

import { logUnexpected } from '#logging/errors';
import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import type {
  FailureCode,
  MarketHistoryRange,
  MarketInterval,
  MarketIntradayRange,
} from './models';
import {
  HISTORY_RANGES,
  INTERVALS,
  INTRADAY_RANGES,
  isMarketDataFailure,
  parseSymbol,
} from './models';

import type { MarketDataRuntime } from './index';

const MAX_SYMBOLS = 50;
const MAX_QUERY = 64;
const MAX_KEY = 200;

const REFUSALS: Record<FailureCode, { status: number; reason: string }> = {
  NO_KEY: { status: 409, reason: 'market-data-no-key' },
  KEY_REFUSED: { status: 502, reason: 'market-data-key-refused' },
  LIMIT_REACHED: { status: 429, reason: 'market-data-rate-limited' },
  RATE_LIMITED: { status: 429, reason: 'market-data-rate-limited' },
  NOT_FOUND: { status: 404, reason: 'market-data-not-found' },
  PLAN_REFUSED: { status: 502, reason: 'market-data-plan-refused' },
  NO_INTRADAY: { status: 404, reason: 'market-data-no-intraday' },
  NOT_STORED: { status: 404, reason: 'market-data-not-stored' },
  UNAVAILABLE: { status: 502, reason: 'market-data-unavailable' },
  MALFORMED: { status: 502, reason: 'market-data-unavailable' },
  ABORTED: { status: 503, reason: 'market-data-unavailable' },
};

export type MarketDataRouterOptions = {
  /** Null without the server's key: no provider key can be kept. */
  runtime: () => MarketDataRuntime | null;
  /** A profile's Tiingo key was saved or removed. */
  onTiingoKeyChanged?: (profileId: string, hasKey: boolean) => void;
};

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function isDay(value: unknown): value is string | undefined {
  return (
    value === undefined ||
    (typeof value === 'string' &&
      DAY.test(value) &&
      new Date(`${value}T00:00:00Z`).toISOString().startsWith(value))
  );
}

const isRange = (value: unknown): value is MarketHistoryRange | undefined =>
  value === undefined || HISTORY_RANGES.some(known => known === value);
const isIntradayRange = (value: unknown): value is MarketIntradayRange =>
  INTRADAY_RANGES.some(known => known === value);
const isMaxAge = (value: unknown): value is number | undefined =>
  value === undefined ||
  (Number.isInteger(value) && Number(value) >= 5 && Number(value) <= 60);
const isInterval = (value: unknown): value is MarketInterval | undefined =>
  value === undefined || INTERVALS.some(known => known === value);

/**
 * A read-only key asks no provider: what it reads changes nothing on the
 * server and spends none of the profile's allowance (ASSISTANT_ACCESS.md).
 */
function isReadOnly(res: Response) {
  return res.locals.read_only === true;
}

function isKey(value: unknown): value is string | null | undefined {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' &&
      value.trim().length > 0 &&
      value.trim().length <= MAX_KEY &&
      !/\s/.test(value.trim()))
  );
}

export function createMarketDataRouter({
  runtime,
  onTiingoKeyChanged,
}: MarketDataRouterOptions) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function runtimeFor(res: Response) {
    const current = runtime();
    if (!current) {
      res.status(503).send({ status: 'error', reason: 'secrets-key-missing' });
    }
    return current;
  }

  function serviceFor(res: Response) {
    const service = runtimeFor(res)?.open(res.locals.profileId) ?? null;
    if (!service && !res.headersSent) {
      res.status(503).send({ status: 'error', reason: 'secrets-key-missing' });
    }
    return service;
  }

  function refuse(res: Response, error: unknown) {
    if (isMarketDataFailure(error)) {
      const { status, reason } = REFUSALS[error.code];
      if (status === 429 && error.retryAfterMs !== null) {
        res.set('Retry-After', String(Math.ceil(error.retryAfterMs / 1000)));
      }
      res.status(status).send({ status: 'error', reason });
      return;
    }
    logUnexpected('market-data', error);
    res.status(500).send({ status: 'error', reason: 'market-data-failed' });
  }

  function invalid(res: Response) {
    res.status(400).send({ status: 'error', reason: 'market-data-invalid' });
  }

  router.get('/settings', (_req, res) => {
    const current = runtimeFor(res);
    if (!current) return;
    try {
      res.send({ status: 'ok', data: current.settings(res.locals.profileId) });
    } catch (error) {
      refuse(res, error);
    }
  });

  router.patch('/settings', (req, res) => {
    const current = runtimeFor(res);
    if (!current) return;
    if (typeof req.body !== 'object' || req.body === null) return invalid(res);
    const { tiingoKey, alphaVantageKey }: Record<string, unknown> = req.body;
    if (!isKey(tiingoKey) || !isKey(alphaVantageKey)) {
      res
        .status(400)
        .send({ status: 'error', reason: 'market-data-invalid-key' });
      return;
    }
    try {
      const profileId: string = res.locals.profileId;
      const settings = current.changeSettings(profileId, {
        tiingoKey: typeof tiingoKey === 'string' ? tiingoKey.trim() : tiingoKey,
        alphaVantageKey:
          typeof alphaVantageKey === 'string'
            ? alphaVantageKey.trim()
            : alphaVantageKey,
      });
      if (tiingoKey !== undefined) {
        onTiingoKeyChanged?.(profileId, settings.hasTiingoKey);
      }
      res.send({ status: 'ok', data: settings });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === 'profile-secrets-key-missing' ||
          error.message === 'profile-secrets-key-mismatch')
      ) {
        res
          .status(503)
          .send({ status: 'error', reason: 'secrets-key-missing' });
        return;
      }
      refuse(res, error);
    }
  });

  router.post('/search', async (req, res) => {
    const query: unknown = req.body?.query;
    if (
      typeof query !== 'string' ||
      query.trim() === '' ||
      query.trim().length > MAX_QUERY
    ) {
      return invalid(res);
    }
    const service = serviceFor(res);
    if (!service) return;
    try {
      res.send({
        status: 'ok',
        data: isReadOnly(res)
          ? service.searchStored(query.trim())
          : await service.search(query.trim()),
      });
    } catch (error) {
      refuse(res, error);
    }
  });

  router.post('/quote', async (req, res) => {
    const raw: unknown = req.body?.symbols;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SYMBOLS) {
      return invalid(res);
    }
    const symbols = raw.map(parseSymbol);
    if (symbols.some(symbol => symbol === null)) return invalid(res);
    const service = serviceFor(res);
    if (!service) return;
    try {
      const unique = [
        ...new Set(symbols.filter((s): s is string => s !== null)),
      ];
      res.send({ status: 'ok', data: await service.quotes(unique) });
    } catch (error) {
      refuse(res, error);
    }
  });

  router.post('/history', async (req, res) => {
    const body: Record<string, unknown> =
      typeof req.body === 'object' && req.body !== null ? req.body : {};
    const symbol = parseSymbol(body.symbol);
    const { range, from, to, interval, refresh } = body;
    if (
      !symbol ||
      !isRange(range) ||
      !isDay(from) ||
      !isDay(to) ||
      !isInterval(interval) ||
      (refresh !== undefined && typeof refresh !== 'boolean') ||
      (from !== undefined && to !== undefined && from > to)
    ) {
      return invalid(res);
    }
    const service = serviceFor(res);
    if (!service) return;
    try {
      res.send({
        status: 'ok',
        data: await service.history({
          symbol,
          range,
          from,
          to,
          interval,
          refresh: !isReadOnly(res) && refresh !== false,
        }),
      });
    } catch (error) {
      refuse(res, error);
    }
  });

  // Not open to read-only keys (READ_KEY_ROUTES): intraday bars are never
  // stored, so every answer may ask the provider.
  router.post('/intraday', async (req, res) => {
    const symbol = parseSymbol(req.body?.symbol);
    const range: unknown = req.body?.range;
    const maxAgeMinutes: unknown = req.body?.maxAgeMinutes;
    if (!symbol || !isIntradayRange(range) || !isMaxAge(maxAgeMinutes)) {
      return invalid(res);
    }
    const service = serviceFor(res);
    if (!service) return;
    try {
      res.send({
        status: 'ok',
        data: await service.intraday({ symbol, range, maxAgeMinutes }),
      });
    } catch (error) {
      refuse(res, error);
    }
  });

  return router;
}
