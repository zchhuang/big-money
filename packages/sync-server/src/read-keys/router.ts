import type { Response } from 'express';
import express from 'express';

import { validateSessionMiddleware } from '#util/middlewares';

import type { ReadKeyError } from './models';
import { createReadKey, listReadKeys, removeReadKey } from './service';

const statusByError: Readonly<Record<ReadKeyError, number>> = {
  'invalid-read-key-name': 400,
  'too-many-read-keys': 409,
  'read-key-not-found': 404,
};

function send(res: Response, result: object | { error: ReadKeyError }) {
  if ('error' in result) {
    const { error } = result as { error: ReadKeyError };
    res.status(statusByError[error]).send({ status: 'error', reason: error });
    return;
  }
  res.send({ status: 'ok', data: result });
}

// A signed-in person's read-only keys, mounted on /account/read-keys. A read
// key cannot reach these routes, so it can neither make nor list keys.
export function createReadKeysRouter() {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/', (_req, res) => {
    send(res, { keys: listReadKeys(res.locals.user_id) });
  });
  router.post('/', (req, res) => {
    send(res, createReadKey(res.locals.user_id, req.body?.name));
  });
  router.delete('/:id', (req, res) => {
    send(res, removeReadKey(res.locals.user_id, String(req.params.id)));
  });
  return router;
}
