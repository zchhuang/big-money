// One line for every request to the API, mounted once, before any router.
import type { NextFunction, Request, Response } from 'express';

import type { FieldsOf } from './events';
import { reason } from './fields';
import { log, newLogId, withLogContext } from './logger';

const MODULES = new Set([
  'account',
  'akahu',
  'alerts',
  'backups',
  'cors-proxy',
  'enablebanking',
  'financial',
  'gocardless',
  'inference',
  'plaid',
  'pluggyai',
  'secret',
  'simplefin',
  'sync',
]);
/** These answer with what a provider wrote, so only their status is logged. */
const ANSWERS_IN_PROVIDER_WORDS = new Set([
  'akahu',
  'cors-proxy',
  'enablebanking',
  'gocardless',
  'pluggyai',
  'simplefin',
]);

function moduleOf(req: Request) {
  const [, first = ''] = req.originalUrl.split(/[/?#]/);
  return MODULES.has(first.toLowerCase()) ? first.toLowerCase() : null;
}

/**
 * The route as we wrote it (`/plaid/items/:id/refresh`), never the address
 * that was asked for, which can hold an ID or anything someone typed.
 */
function routeOf(req: Request, module: string) {
  const path: unknown = req.route?.path;
  if (typeof path !== 'string') return `/${module}/*`;
  const mount =
    req.baseUrl.toLowerCase() === '/plaid/webhook' ? '/webhook' : '';
  return `/${module}${mount}${path === '/' ? '' : path}`;
}

export function logRequests(req: Request, res: Response, next: NextFunction) {
  const module = moduleOf(req);
  const ids = { req: newLogId() };
  if (module === null || req.method === 'OPTIONS') {
    withLogContext(ids, next);
    return;
  }

  let refusal: string | null = null;
  if (!ANSWERS_IN_PROVIDER_WORDS.has(module)) {
    const json = res.json.bind(res);
    res.json = body => {
      if (body?.status === 'error') {
        refusal = reason.render(body.reason) ?? null;
      }
      return json(body);
    };
  }

  const start = performance.now();
  // Always emitted, after the answer or when the client went away.
  res.once('close', () => {
    const isDone = res.writableFinished;
    const level = isDone && res.statusCode >= 500 ? 'warn' : 'info';
    withLogContext(ids, () =>
      log[level]('http.request', {
        method: req.method as FieldsOf<'http.request'>['method'],
        route: routeOf(req, module),
        status: isDone ? res.statusCode : null,
        ms: Math.round(performance.now() - start),
        aborted: isDone ? null : true,
        reason: refusal,
      }),
    );
  });
  withLogContext(ids, next);
}
