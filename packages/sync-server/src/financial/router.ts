import type { Request, Response } from 'express';
import express from 'express';

import {
  requireActiveFileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import type { createFinancialService } from './service';

type FinancialService = ReturnType<typeof createFinancialService>;
// Returns the store for an authorized budget, or null when the server has no
// financial encryption key configured.
export type OpenFinancialStore = (fileId: string) => FinancialService | null;

const statusByReason: Readonly<Record<string, number>> = {
  'financial-account-not-found': 404,
  'financial-budget-not-active': 404,
  'financial-account-already-mapped': 409,
  'financial-actual-account-already-mapped': 409,
};
// A store that cannot be opened (an unreadable key, say) is a configuration
// problem, reported like a missing key rather than as an internal failure.
function open(openStore: OpenFinancialStore, fileId: string, res: Response) {
  let store;
  try {
    store = openStore(fileId);
  } catch {
    res
      .status(503)
      .send({ status: 'error', reason: 'financial-invalid-configuration' });
    return null;
  }
  if (!store) {
    res
      .status(503)
      .send({ status: 'error', reason: 'financial-not-configured' });
  }
  return store;
}
function isOptionalDate(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}
function failure(error: unknown, res: Response) {
  const reason = error instanceof Error ? error.message : '';
  if (reason.startsWith('invalid-')) {
    res.status(400).send({ status: 'error', reason });
  } else if (statusByReason[reason]) {
    res.status(statusByReason[reason]).send({ status: 'error', reason });
  } else {
    res
      .status(500)
      .send({ status: 'error', reason: 'financial-operation-failed' });
  }
}

export function createFinancialRouter(openStore: OpenFinancialStore) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireActiveFileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  function route(
    path: string,
    action: (req: Request, store: FinancialService) => unknown,
  ) {
    router.post(path, (req, res) => {
      const store = open(openStore, res.locals.fileId, res);
      if (!store) return;
      try {
        res.send({ status: 'ok', data: action(req, store) ?? null });
      } catch (error) {
        failure(error, res);
      }
    });
  }

  route('/accounts', (_req, store) => store.accounts());
  route('/accounts/:id/map', (req, store) => {
    const actualAccountId: unknown = req.body?.actualAccountId;
    const importStartDate: unknown = req.body?.importStartDate;
    if (typeof actualAccountId !== 'string') {
      throw new Error('invalid-actual-account-id');
    }
    if (!isOptionalDate(importStartDate)) {
      throw new Error('invalid-financial-date');
    }
    return store.mapAccount(
      String(req.params.id),
      actualAccountId,
      importStartDate,
    );
  });
  return router;
}
