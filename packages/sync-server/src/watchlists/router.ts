import type { Request, Response } from 'express';
import express from 'express';

import { logUnexpected } from '#logging/errors';
import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import {
  parseAssetType,
  parseItemChange,
  parseName,
  parseTicker,
} from './models';
import type { WatchlistService } from './service';

// Returns the request's profile's watchlists, or null when the server has
// no vault key (they are sealed with it, like the financial records).
export type OpenWatchlists = (profileId: string) => WatchlistService | null;

const statusByReason: Readonly<Record<string, number>> = {
  'watchlist-not-found': 404,
  'watchlist-item-not-found': 404,
  'watchlist-limit': 409,
  'watchlist-item-limit': 409,
};

function failure(error: unknown, res: Response) {
  const reason = error instanceof Error ? error.message : '';
  if (reason.startsWith('invalid-')) {
    res.status(400).send({ status: 'error', reason });
  } else if (statusByReason[reason]) {
    res.status(statusByReason[reason]).send({ status: 'error', reason });
  } else {
    // Never the request: it may hold the person's note.
    logUnexpected('watchlists', error);
    res
      .status(500)
      .send({ status: 'error', reason: 'watchlist-operation-failed' });
  }
}

function optionalId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !value || value.length > 64) {
    throw new Error('invalid-watchlist-id');
  }
  return value;
}
function requiredId(value: unknown): string {
  const id = optionalId(value);
  if (id === null) throw new Error('invalid-watchlist-id');
  return id;
}

/**
 * Watchlists, for the request's financial profile. Needs no budget: the
 * lists belong to the profile. `/list` changes nothing, so a read-only key
 * may call it (READ_KEY_ROUTES); every other route is shut to keys.
 */
export function createWatchlistsRouter(openWatchlists: OpenWatchlists) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  function route(
    path: string,
    action: (req: Request, watchlists: WatchlistService) => unknown,
  ) {
    router.post(path, (req, res) => {
      let watchlists: WatchlistService | null;
      try {
        watchlists = openWatchlists(res.locals.profileId);
      } catch (error) {
        logUnexpected('watchlists', error);
        res.status(503).send({
          status: 'error',
          reason: 'watchlists-invalid-configuration',
        });
        return;
      }
      if (!watchlists) {
        res
          .status(503)
          .send({ status: 'error', reason: 'watchlists-not-configured' });
        return;
      }
      try {
        res.send({ status: 'ok', data: action(req, watchlists) ?? null });
      } catch (error) {
        failure(error, res);
      }
    });
  }

  route('/list', (_req, watchlists) => watchlists.list());
  route('/save', (req, watchlists) => ({
    id: watchlists.saveList(
      optionalId(req.body?.id),
      parseName(req.body?.name),
    ),
  }));
  route('/remove', (req, watchlists) =>
    watchlists.removeList(requiredId(req.body?.id)),
  );
  route('/items/add', (req, watchlists) => ({
    id: watchlists.addItem(
      requiredId(req.body?.watchlistId),
      parseTicker(req.body?.symbol),
      parseAssetType(req.body?.assetType),
    ),
  }));
  route('/items/change', (req, watchlists) =>
    watchlists.changeItem(
      requiredId(req.body?.id),
      parseItemChange(req.body?.change),
    ),
  );
  route('/items/remove', (req, watchlists) =>
    watchlists.removeItem(requiredId(req.body?.id)),
  );
  return router;
}
