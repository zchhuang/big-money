import createDebug from 'debug';
import type { NextFunction, Request, Response } from 'express';
import * as expressWinston from 'express-winston';
import * as winston from 'winston';

import { getAccountDb, isAdmin } from '#account-db';
import { runInProfile } from '#profiles/request-scope';
import { createProfileService } from '#profiles/service';
import { canAccessActiveFile } from '#services/user-service';

import { isValidFileId } from './paths';
import { validateSession } from './validate-user';

async function errorMiddleware(
  err: Error,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  debugSensitive('Error on %s %s: %O', req.method, req.baseUrl + req.path, err);

  if (res.headersSent) {
    // If you call next() with an error after you have started writing the response
    // (for example, if you encounter an error while streaming the response
    // to the client), the Express default error handler closes
    // the connection and fails the request.

    // So when you add a custom error handler, you must delegate
    // to the default Express error handler, when the headers
    // have already been sent to the client
    // Source: https://expressjs.com/en/guide/error-handling.html
    return next(new Error('Request failed after response headers were sent'));
  }

  console.log(`Error on endpoint %s`, {
    method: req.method,
    path: req.baseUrl + req.path,
    statusCode: 500,
  });
  res.status(500).send({ status: 'error', reason: 'internal-error' });
}

const debugSensitive = createDebug('actual-sensitive:server');

const validateSessionMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const session = await validateSession(req, res);
  if (!session) {
    return;
  }

  res.locals = session;
  next();
};

// Requires an X-Actual-File-Id the signed-in user can access, and exposes it as
// res.locals.fileId. Use after validateSessionMiddleware.
const requireActiveFileMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const fileId = req.get('X-Actual-File-Id');
  if (!fileId || !isValidFileId(fileId)) {
    res.status(400).send({ status: 'error', reason: 'invalid-file-id' });
    return;
  }
  if (!canAccessActiveFile(fileId, res.locals.user_id)) {
    res.status(403).send({ status: 'error', reason: 'file-access-denied' });
    return;
  }
  res.locals.fileId = fileId;
  next();
};

// Sets res.locals.profileId to the financial profile the request acts for:
// X-Actual-Profile-Id when the signed-in user is an enabled member of it,
// otherwise their personal profile. Use after validateSessionMiddleware.
const requireProfileMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const profileId = createProfileService(getAccountDb().db).resolveProfile(
    res.locals.user_id,
    req.get('X-Actual-Profile-Id'),
  );
  if (!profileId) {
    res.status(403).send({ status: 'error', reason: 'profile-access-denied' });
    return;
  }
  res.locals.profileId = profileId;
  // Code below the router that reads profile-owned state (connector secrets)
  // finds the profile here.
  runInProfile(profileId, next);
};

// Requires that the request's budget (requireActiveFileMiddleware) is one of
// the request's profile's (requireProfileMiddleware). Opening a budget someone
// shared does not open its owner's bank data. Use after both.
const requireProfileBudgetMiddleware = (
  _req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (
    !createProfileService(getAccountDb().db).holdsBudget(
      res.locals.profileId,
      res.locals.fileId,
    )
  ) {
    res.status(403).send({ status: 'error', reason: 'budget-not-in-profile' });
    return;
  }
  next();
};

// A valid session and its financial profile (requireProfileMiddleware), for
// routers mounted without validateSessionMiddleware: Actual's other bank-sync
// connectors, whose secrets belong to the profile.
const requireProfileSessionMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const session = await validateSession(req, res);
  if (!session) {
    return;
  }
  res.locals = session;
  requireProfileMiddleware(req, res, next);
};

// Server administration only (auth's user management).
const requireAdminSessionMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const session = await validateSession(req, res);
  if (!session) {
    return;
  }
  if (!isAdmin(session.user_id)) {
    res.status(403).send({ status: 'error', reason: 'not-admin' });
    return;
  }
  res.locals = session;
  next();
};

const requestLoggerMiddleware = expressWinston.logger({
  transports: [new winston.transports.Console()],
  msg: 'HTTP request',
  requestWhitelist: ['method', 'path'],
  responseWhitelist: ['statusCode'],
  requestFilter: (req, key) =>
    key === 'path' ? req.baseUrl + req.path : req.method,
  format: winston.format.combine(
    ...(Object.prototype.hasOwnProperty.call(process.env, 'NO_COLOR')
      ? []
      : [winston.format.colorize()]),
    winston.format.timestamp(),
    winston.format.printf(args => {
      const { timestamp, level, meta } = args;
      const { res, req } = meta as { res: Response; req: Request };

      return `${String(timestamp)} ${String(level)}: ${req.method} ${res.statusCode} ${req.path}`;
    }),
  ),
});

export {
  validateSessionMiddleware,
  requireActiveFileMiddleware,
  requireAdminSessionMiddleware,
  requireProfileMiddleware,
  requireProfileSessionMiddleware,
  requireProfileBudgetMiddleware,
  errorMiddleware,
  requestLoggerMiddleware,
};
