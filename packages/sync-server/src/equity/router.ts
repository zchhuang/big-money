import type { Request, Response } from 'express';
import express from 'express';

import { logUnexpected } from '#logging/errors';
import {
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import type { EquityService } from './service';
import { parseCompany, parseDocument, parseGrant } from './service';

// Returns the request's profile's equity, or null when the server has no
// vault key (equity is sealed with it, like the financial records).
export type OpenEquity = (profileId: string) => EquityService | null;

const statusByReason: Readonly<Record<string, number>> = {
  'equity-company-not-found': 404,
  'equity-grant-not-found': 404,
  'equity-document-not-found': 404,
  'equity-document-limit': 409,
  'equity-document-too-large': 413,
};

function failure(error: unknown, res: Response) {
  const reason = error instanceof Error ? error.message : '';
  if (reason.startsWith('invalid-')) {
    res.status(400).send({ status: 'error', reason });
  } else if (statusByReason[reason]) {
    res.status(statusByReason[reason]).send({ status: 'error', reason });
  } else {
    // Never the request: it may hold a document or the owner's figures.
    logUnexpected('financial', error);
    res
      .status(500)
      .send({ status: 'error', reason: 'equity-operation-failed' });
  }
}

function optionalId(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !value) throw new Error('invalid-equity-id');
  return value;
}
function requiredId(value: unknown): string {
  const id = optionalId(value);
  if (id === null) throw new Error('invalid-equity-id');
  return id;
}

/**
 * Equity entered by hand, for the request's financial profile. Needs no
 * budget: the records belong to the profile, and its accounts reach every
 * budget through the financial module.
 */
export function createEquityRouter(openEquity: OpenEquity) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  function route(
    path: string,
    action: (req: Request, equity: EquityService) => unknown,
  ) {
    router.post(path, (req, res) => {
      let equity: EquityService | null;
      try {
        equity = openEquity(res.locals.profileId);
      } catch (error) {
        logUnexpected('financial', error);
        res
          .status(503)
          .send({ status: 'error', reason: 'financial-invalid-configuration' });
        return;
      }
      if (!equity) {
        res
          .status(503)
          .send({ status: 'error', reason: 'financial-not-configured' });
        return;
      }
      try {
        res.send({ status: 'ok', data: action(req, equity) ?? null });
      } catch (error) {
        failure(error, res);
      }
    });
  }

  route('/overview', (_req, equity) => equity.overview());
  route('/companies/save', (req, equity) => ({
    id: equity.saveCompany(
      optionalId(req.body?.id),
      parseCompany(req.body?.company),
    ),
  }));
  route('/companies/remove', (req, equity) =>
    equity.removeCompany(requiredId(req.body?.id)),
  );
  route('/grants/save', (req, equity) => ({
    id: equity.saveGrant(
      requiredId(req.body?.companyId),
      optionalId(req.body?.id),
      parseGrant(req.body?.grant),
    ),
  }));
  route('/grants/remove', (req, equity) =>
    equity.removeGrant(requiredId(req.body?.id)),
  );
  route('/documents/add', (req, equity) =>
    equity.addDocument(
      requiredId(req.body?.grantId),
      parseDocument(req.body?.document),
    ),
  );
  route('/documents/get', (req, equity) =>
    equity.document(requiredId(req.body?.id)),
  );
  route('/documents/remove', (req, equity) =>
    equity.removeDocument(requiredId(req.body?.id)),
  );
  return router;
}
