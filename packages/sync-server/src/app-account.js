import express from 'express';
import rateLimit from 'express-rate-limit';

import {
  getServerPrefs,
  getUserInfo,
  isAdmin,
  setServerPrefs,
} from './account-db';
import { createAuthRouter } from './auth/router';
import { createReadKeysRouter } from './read-keys/router';
import { errorMiddleware, requestLoggerMiddleware } from './util/middlewares';
import { areAuthAttemptsLimited } from './util/rate-limit';
import { validateSession } from './util/validate-user';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(errorMiddleware);
app.use(requestLoggerMiddleware);

// 5 failed attempts per 15 minutes per address. Sign-up, log-in and password
// changes count separately, so failing one does not lock out the others.
function createAuthRateLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    legacyHeaders: false,
    standardHeaders: true,
    skipSuccessfulRequests: true,
    skip: () => !areAuthAttemptsLimited(process.env),
    message: { status: 'error', reason: 'too-many-requests' },
  });
}

const authRateLimiters = {
  signUp: createAuthRateLimiter(),
  logIn: createAuthRateLimiter(),
  changePassword: createAuthRateLimiter(),
  // Every request counts: the owner has no reason to make many invites.
  createInvite: rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    legacyHeaders: false,
    standardHeaders: true,
    skip: () => !areAuthAttemptsLimited(process.env),
    message: { status: 'error', reason: 'too-many-requests' },
  }),
};

// For tests: clears every auth limiter's count for one address.
function resetAuthRateLimits(key) {
  for (const limiter of Object.values(authRateLimiters)) {
    limiter.resetKey(key);
  }
}

export { app as handlers, resetAuthRateLimits };

// Sign-up, log-in, log-out and password changes are Big Money's per-user
// accounts (src/auth). Actual's shared-password, header and OpenID logins are
// not offered.
app.use(createAuthRouter(authRateLimiters));
app.use('/read-keys', createReadKeysRouter());

app.post('/server-prefs', (req, res) => {
  const session = validateSession(req, res);
  if (!session) return;

  if (!isAdmin(session.user_id)) {
    res.status(403).send({
      status: 'error',
      reason: 'forbidden',
      details: 'permission-not-found',
    });
    return;
  }

  const { prefs } = req.body || {};

  if (!prefs || typeof prefs !== 'object') {
    res.status(400).send({ status: 'error', reason: 'invalid-prefs' });
    return;
  }

  setServerPrefs(prefs);

  res.send({ status: 'ok', data: {} });
});

app.get('/validate', (req, res) => {
  const session = validateSession(req, res);
  // A read-only key learns whose budgets it opens, and nothing about the
  // account's sign-in or the server's settings.
  if (session?.read_only) {
    res.send({
      status: 'ok',
      data: {
        validated: true,
        readOnly: true,
        userId: session.user_id,
        loginMethod: session.auth_method,
      },
    });
    return;
  }
  if (session) {
    const user = getUserInfo(session.user_id);
    if (!user) {
      res.status(400).send({ status: 'error', reason: 'User not found' });
      return;
    }

    res.send({
      status: 'ok',
      data: {
        validated: true,
        userName: user?.user_name,
        permission: user?.role,
        userId: session?.user_id,
        displayName: user?.display_name,
        loginMethod: session?.auth_method,
        prefs: getServerPrefs(),
      },
    });
  }
});
