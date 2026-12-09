import type { RequestHandler, Response } from 'express';
import express from 'express';

import { requireAdminSessionMiddleware } from '#util/middlewares';
import { validateSession } from '#util/validate-user';

import type { AuthError } from './models';
import { ACCOUNT_AUTH_METHOD } from './models';
import {
  accountStatus,
  changePassword,
  createInvite,
  logIn,
  logOut,
  signUp,
} from './service';

const statusByError: Readonly<Record<AuthError, number>> = {
  'invalid-email': 400,
  'invalid-password': 400,
  'invalid-login': 400,
  'invalid-current-password': 400,
  'email-taken': 409,
  'claim-password-required': 403,
  'needs-operator': 403,
  'invite-required': 403,
  'invalid-invite': 403,
  'account-not-found': 404,
};

function send(res: Response, result: { error: AuthError } | object) {
  if ('error' in result) {
    res
      .status(statusByError[result.error])
      .send({ status: 'error', reason: result.error });
    return;
  }
  res.send({ status: 'ok', data: result });
}

// Big Money's sign-up and log-in, mounted on /account. Actual's shared
// password, header and OpenID logins are off: they would sign anyone in as
// one shared user.
export function createAuthRouter(rateLimiters: {
  signUp: RequestHandler;
  logIn: RequestHandler;
  changePassword: RequestHandler;
  createInvite: RequestHandler;
}) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/needs-bootstrap', (_req, res) => {
    res.send({
      status: 'ok',
      data: {
        bootstrapped: true,
        loginMethod: ACCOUNT_AUTH_METHOD,
        availableLoginMethods: [
          {
            method: ACCOUNT_AUTH_METHOD,
            displayName: 'Email and password',
            active: 1,
          },
        ],
        // Accounts are separate, not shared: the client hides Actual's user
        // directory, access sharing and OpenID settings when this is false.
        multiuser: false,
        ...accountStatus(),
      },
    });
  });

  router.get('/login-methods', (_req, res) => {
    res.send({
      status: 'ok',
      methods: [
        {
          method: ACCOUNT_AUTH_METHOD,
          displayName: 'Email and password',
          active: 1,
        },
      ],
    });
  });

  router.post('/bootstrap', (_req, res) => {
    res.status(410).send({ status: 'error', reason: 'legacy-login-disabled' });
  });

  router.post('/signup', rateLimiters.signUp, async (req, res) => {
    send(
      res,
      await signUp(
        req.body?.email,
        req.body?.password,
        req.body?.legacyPassword,
        req.body?.invite,
      ),
    );
  });

  // The owner (the first account) invites each later account.
  router.post(
    '/invites',
    rateLimiters.createInvite,
    requireAdminSessionMiddleware,
    (_req, res) => {
      const invite = createInvite({ createdBy: res.locals.user_id });
      res.send({
        status: 'ok',
        data: { invite: invite.token, expiresAt: invite.expiresAt },
      });
    },
  );

  router.post('/login', rateLimiters.logIn, async (req, res) => {
    send(res, await logIn(req.body?.email, req.body?.password));
  });

  router.post('/logout', (req, res) => {
    const token: unknown = req.body?.token ?? req.get('X-Actual-Token');
    if (typeof token !== 'string' || !token) {
      res.status(400).send({ status: 'error', reason: 'invalid-token' });
      return;
    }
    logOut(token);
    res.send({ status: 'ok', data: {} });
  });

  router.post(
    '/change-password',
    rateLimiters.changePassword,
    async (req, res) => {
      const session = validateSession(req, res);
      if (!session) return;
      send(
        res,
        await changePassword(
          session.user_id,
          req.body?.currentPassword,
          req.body?.password,
        ),
      );
    },
  );

  return router;
}
