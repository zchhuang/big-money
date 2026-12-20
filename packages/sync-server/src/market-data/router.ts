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

import type { FailureCode, MarketHistoryRange } from './models';
import { HISTORY_RANGES, isMarketDataFailure, parseSymbol } from './models';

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
      res.send({ status: 'ok', data: await service.search(query.trim()) });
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
    const symbol = parseSymbol(req.body?.symbol);
    const range: unknown = req.body?.range ?? '1y';
    const isRange = (value: unknown): value is MarketHistoryRange =>
      HISTORY_RANGES.some(known => known === value);
    if (!symbol || !isRange(range)) return invalid(res);
    const service = serviceFor(res);
    if (!service) return;
    try {
      res.send({ status: 'ok', data: await service.history(symbol, range) });
    } catch (error) {
      refuse(res, error);
    }
  });

  return router;
}
