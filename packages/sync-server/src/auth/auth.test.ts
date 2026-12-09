import express from 'express';
import request from 'supertest';

import { getAccountDb, getSession } from '#account-db';
import { hashPassword } from '#accounts/password';
import { handlers as accountApp, resetAuthRateLimits } from '#app-account';
import { validateSessionMiddleware } from '#util/middlewares';

import { MIN_PASSWORD_LENGTH, SESSION_TTL_SECONDS } from './models';
import { createInvite, resetPassword, revokeInvites } from './service';
import { hashSessionToken } from './tokens';

const PASSWORD = 'correct horse battery';
const OTHER_PASSWORD = 'another long secret';

// A route behind the real session check, to see what a token can reach.
const protectedApp = express();
protectedApp.use(express.json());
protectedApp.get('/me', validateSessionMiddleware, (_req, res) => {
  res.send({ userId: res.locals.user_id });
});

function db() {
  return getAccountDb();
}

function credentialedUserIds(): string[] {
  return db()
    .all('SELECT user_id FROM user_credentials')
    .map((row: { user_id: string }) => row.user_id);
}

function clearAccounts() {
  const ids = credentialedUserIds();
  db().mutate('DELETE FROM user_credentials');
  for (const id of ids) {
    db().mutate('DELETE FROM sessions WHERE user_id = ?', [id]);
    db().mutate('DELETE FROM users WHERE id = ?', [id]);
  }
  db().mutate("DELETE FROM sessions WHERE user_id = 'legacy-anonymous'");
  db().mutate("DELETE FROM users WHERE id = 'legacy-anonymous'");
  // Each test starts as a fresh install, with no login method configured.
  db().mutate('DELETE FROM auth');
  db().mutate('DELETE FROM invites');
}

async function signUp(email: string, password = PASSWORD, extra = {}) {
  return request(accountApp)
    .post('/signup')
    .send({ email, password, ...extra });
}

// The first account claims the server; every later one needs an invite.
function invite() {
  return createInvite({}).token;
}

async function logIn(email: string, password = PASSWORD) {
  return request(accountApp).post('/login').send({ email, password });
}

beforeEach(() => {
  resetAuthRateLimits('127.0.0.1');
  resetAuthRateLimits('::ffff:127.0.0.1');
  clearAccounts();
});

afterAll(() => {
  clearAccounts();
});

describe('sign up', () => {
  it('creates an account and returns a working session token', async () => {
    const res = await signUp('Ada@Example.com ');

    expect(res.statusCode).toBe(200);
    const token = res.body.data.token;
    expect(typeof token).toBe('string');
    const me = await request(protectedApp)
      .get('/me')
      .set('X-Actual-Token', token);
    expect(me.statusCode).toBe(200);
    const user = db().first(
      'SELECT users.user_name, users.role FROM users JOIN user_credentials ON user_credentials.user_id = users.id WHERE users.id = ?',
      [me.body.userId],
    );
    expect(user).toEqual({ user_name: 'ada@example.com', role: 'ADMIN' });
  });

  it('gives every new account one personal profile it owns', async () => {
    await signUp('first@example.com');
    await signUp('second@example.com', PASSWORD, { invite: invite() });
    const ids = credentialedUserIds();
    expect(ids).toHaveLength(2);
    for (const userId of ids) {
      expect(
        db().all(
          `SELECT profile_members.role FROM profiles
           JOIN profile_members ON profile_members.profile_id = profiles.id
           WHERE profiles.personal_user_id = ? AND profile_members.user_id = ?`,
          [userId, userId],
        ),
      ).toEqual([{ role: 'owner' }]);
    }
  });

  it('makes only the first account an admin', async () => {
    await signUp('first@example.com');
    const second = await signUp('second@example.com', PASSWORD, {
      invite: invite(),
    });
    const me = await request(protectedApp)
      .get('/me')
      .set('X-Actual-Token', second.body.data.token);

    expect(
      db().first('SELECT role, owner FROM users WHERE id = ?', [
        me.body.userId,
      ]),
    ).toEqual({ role: 'BASIC', owner: 0 });
  });

  it('refuses an email that is already registered, in any case', async () => {
    await signUp('ada@example.com');
    const res = await signUp('ADA@example.com', OTHER_PASSWORD, {
      invite: invite(),
    });

    expect(res.statusCode).toBe(409);
    expect(res.body.reason).toBe('email-taken');
    expect(credentialedUserIds()).toHaveLength(1);
  });

  it.each([
    ['', 'invalid-email'],
    ['not-an-email', 'invalid-email'],
    ['a b@example.com', 'invalid-email'],
    [`${'a'.repeat(250)}@example.com`, 'invalid-email'],
  ])('refuses the email %j', async (email, reason) => {
    const res = await signUp(email);
    expect(res.statusCode).toBe(400);
    expect(res.body.reason).toBe(reason);
  });

  it('refuses a short, missing or oversized password', async () => {
    for (const password of [
      'x'.repeat(MIN_PASSWORD_LENGTH - 1),
      undefined,
      12345678901234,
      'x'.repeat(1025),
    ]) {
      const res = await request(accountApp)
        .post('/signup')
        .send({ email: 'ada@example.com', password });
      expect(res.statusCode).toBe(400);
      expect(res.body.reason).toBe('invalid-password');
    }
    expect(credentialedUserIds()).toHaveLength(0);
  });

  it('stores an argon2id hash, never the password', async () => {
    await signUp('ada@example.com');
    const row = db().first('SELECT password_hash FROM user_credentials');
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    expect(row.password_hash).not.toContain(PASSWORD);
  });

  it('stores only a hash of the session token', async () => {
    const res = await signUp('ada@example.com');
    const token = res.body.data.token;

    expect(
      db().first('SELECT 1 FROM sessions WHERE token = ?', [token]),
    ).toBeNull();
    expect(
      db().first('SELECT expires_at FROM sessions WHERE token = ?', [
        hashSessionToken(token),
      ]),
    ).toBeTruthy();
  });
});

describe('invites', () => {
  function inviteRows() {
    return db().all('SELECT token_hash, used_at FROM invites');
  }

  it('refuses a second sign-up without an invite', async () => {
    await signUp('owner@example.com');
    const status = await request(accountApp).get('/needs-bootstrap');
    const res = await signUp('stranger@example.com');

    expect(status.body.data).toMatchObject({
      hasAccounts: true,
      inviteRequired: true,
    });
    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('invite-required');
    expect(credentialedUserIds()).toHaveLength(1);
  });

  it('does not ask the first account for an invite', async () => {
    const status = await request(accountApp).get('/needs-bootstrap');
    expect(status.body.data).toMatchObject({
      hasAccounts: false,
      inviteRequired: false,
    });
  });

  it('refuses an unknown invite without saying whether the email is taken', async () => {
    await signUp('owner@example.com');
    const unknownEmail = await signUp('stranger@example.com', PASSWORD, {
      invite: 'made-up-invite',
    });
    const takenEmail = await signUp('owner@example.com', PASSWORD, {
      invite: 'made-up-invite',
    });

    expect(unknownEmail.statusCode).toBe(403);
    expect(unknownEmail.body.reason).toBe('invalid-invite');
    expect(takenEmail.body).toEqual(unknownEmail.body);
  });

  it('creates a basic account with a valid invite and uses it up', async () => {
    await signUp('owner@example.com');
    const token = invite();

    const res = await signUp('friend@example.com', PASSWORD, {
      invite: token,
    });

    expect(res.statusCode).toBe(200);
    expect(credentialedUserIds()).toHaveLength(2);
    expect(
      db().first(
        "SELECT role FROM users WHERE user_name = 'friend@example.com'",
      ),
    ).toEqual({ role: 'BASIC' });
    expect(inviteRows()).toEqual([
      { token_hash: hashSessionToken(token), used_at: expect.any(Number) },
    ]);
  });

  it('refuses an invite that was already used', async () => {
    await signUp('owner@example.com');
    const token = invite();
    await signUp('friend@example.com', PASSWORD, { invite: token });

    const res = await signUp('second-friend@example.com', PASSWORD, {
      invite: token,
    });

    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('invalid-invite');
    expect(credentialedUserIds()).toHaveLength(2);
  });

  it('refuses an expired invite', async () => {
    await signUp('owner@example.com');
    const token = invite();
    db().mutate('UPDATE invites SET expires_at = ?', [
      Math.floor(Date.now() / 1000) - 1,
    ]);

    const res = await signUp('friend@example.com', PASSWORD, {
      invite: token,
    });

    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('invalid-invite');
    expect(credentialedUserIds()).toHaveLength(1);
  });

  it('keeps an invite usable when the sign-up fails for another reason', async () => {
    await signUp('owner@example.com');
    const token = invite();

    const taken = await signUp('owner@example.com', PASSWORD, {
      invite: token,
    });
    const res = await signUp('friend@example.com', PASSWORD, {
      invite: token,
    });

    expect(taken.body.reason).toBe('email-taken');
    expect(res.statusCode).toBe(200);
  });

  it('lets only the owner create invites, and stores only their hash', async () => {
    const owner = (await signUp('owner@example.com')).body.data.token;
    const friend = (
      await signUp('friend@example.com', PASSWORD, { invite: invite() })
    ).body.data.token;

    const anonymous = await request(accountApp).post('/invites').send({});
    const notOwner = await request(accountApp)
      .post('/invites')
      .set('X-Actual-Token', friend)
      .send({});
    const created = await request(accountApp)
      .post('/invites')
      .set('X-Actual-Token', owner)
      .send({});

    expect(anonymous.statusCode).toBe(401);
    expect(notOwner.statusCode).toBe(403);
    expect(created.statusCode).toBe(200);
    const token = created.body.data.invite;
    expect(typeof token).toBe('string');
    expect(created.body.data.expiresAt).toBeGreaterThan(Date.now() / 1000);
    expect(
      db().first('SELECT 1 FROM invites WHERE token_hash = ?', [token]),
    ).toBeNull();
    expect(
      (
        await signUp('third@example.com', PASSWORD, {
          invite: token,
        })
      ).statusCode,
    ).toBe(200);
  });

  it('lets only one of two simultaneous first sign-ups claim the server', async () => {
    const results = await Promise.all([
      signUp('one@example.com'),
      signUp('two@example.com'),
    ]);

    expect(results.map(res => res.statusCode).sort((a, b) => a - b)).toEqual([
      200, 403,
    ]);
    expect(results.map(res => res.body.reason)).toContain('invite-required');
    expect(credentialedUserIds()).toHaveLength(1);
    expect(
      db().all(
        "SELECT users.id FROM users JOIN user_credentials ON user_credentials.user_id = users.id WHERE users.role = 'ADMIN'",
      ),
    ).toHaveLength(1);
  });

  it("ends the owner's invites when the owner is disabled or demoted, but not the operator's", async () => {
    const owner = (await signUp('owner@example.com')).body.data.token;
    const fromOwner = async () =>
      (
        await request(accountApp)
          .post('/invites')
          .set('X-Actual-Token', owner)
          .send({})
      ).body.data.invite as string;
    const demoted = await fromOwner();
    const disabled = await fromOwner();
    const fromOperator = invite();
    const ownerId = credentialedUserIds()[0];

    db().mutate("UPDATE users SET role = 'BASIC' WHERE id = ?", [ownerId]);
    const afterDemotion = await signUp('one@example.com', PASSWORD, {
      invite: demoted,
    });
    db().mutate("UPDATE users SET role = 'ADMIN', enabled = 0 WHERE id = ?", [
      ownerId,
    ]);
    const afterDisabling = await signUp('two@example.com', PASSWORD, {
      invite: disabled,
    });
    const operators = await signUp('three@example.com', PASSWORD, {
      invite: fromOperator,
    });

    expect(afterDemotion.body.reason).toBe('invalid-invite');
    expect(afterDisabling.body.reason).toBe('invalid-invite');
    expect(operators.statusCode).toBe(200);
  });

  it('lets the operator revoke every unused invite', async () => {
    await signUp('owner@example.com');
    const used = invite();
    await signUp('friend@example.com', PASSWORD, { invite: used });
    const unused = [invite(), invite()];

    expect(revokeInvites()).toBe(2);
    const res = await signUp('late@example.com', PASSWORD, {
      invite: unused[0],
    });
    expect(res.body.reason).toBe('invalid-invite');
    expect(db().all('SELECT used_by FROM invites')).toHaveLength(1);
  });

  it('rate limits creating invites', async () => {
    const owner = (await signUp('owner@example.com')).body.data.token;
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      statuses.push(
        (
          await request(accountApp)
            .post('/invites')
            .set('X-Actual-Token', owner)
            .send({})
        ).statusCode,
      );
    }
    expect(statuses.slice(0, 20).every(status => status === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });

  it('lets only one of two racing sign-ups use an invite', async () => {
    await signUp('owner@example.com');
    const token = invite();

    const results = await Promise.all([
      signUp('one@example.com', PASSWORD, { invite: token }),
      signUp('two@example.com', PASSWORD, { invite: token }),
    ]);

    expect(results.map(res => res.statusCode).sort((a, b) => a - b)).toEqual([
      200, 403,
    ]);
    expect(credentialedUserIds()).toHaveLength(2);
  });
});

describe('taking over an existing server', () => {
  async function seedLegacyServer() {
    // Other test files leave anonymous users behind in the shared database; a
    // real server has exactly one.
    db().mutate(
      "UPDATE users SET user_name = 'stale-' || id WHERE user_name = ''",
    );
    db().mutate(
      "INSERT INTO auth (method, display_name, extra_data, active) VALUES ('password', 'Password', ?, 1)",
      [await hashPassword('old server password')],
    );
    db().mutate(
      "INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES ('legacy-anonymous', '', '', 1, 1, 'ADMIN')",
    );
  }

  it('reports that the first sign-up must give the old password', async () => {
    await seedLegacyServer();
    const res = await request(accountApp).get('/needs-bootstrap');

    expect(res.body.data).toMatchObject({
      bootstrapped: true,
      loginMethod: 'account',
      hasAccounts: false,
      needsClaim: true,
    });
  });

  it('refuses the first sign-up without the right old password', async () => {
    await seedLegacyServer();

    const missing = await signUp('ada@example.com');
    const wrong = await signUp('ada@example.com', PASSWORD, {
      legacyPassword: 'not it',
    });

    expect(missing.statusCode).toBe(403);
    expect(missing.body.reason).toBe('claim-password-required');
    expect(wrong.statusCode).toBe(403);
    expect(wrong.body.reason).toBe('claim-password-required');
    expect(credentialedUserIds()).toHaveLength(0);
  });

  it('gives the first account the old user id and retires the shared password', async () => {
    await seedLegacyServer();

    const res = await signUp('ada@example.com', PASSWORD, {
      legacyPassword: 'old server password',
    });

    expect(res.statusCode).toBe(200);
    expect(credentialedUserIds()).toEqual(['legacy-anonymous']);
    expect(
      db().first("SELECT user_name FROM users WHERE id = 'legacy-anonymous'"),
    ).toEqual({ user_name: 'ada@example.com' });
    // The old user keeps its personal profile, and with it its bank data.
    expect(
      db().all(
        "SELECT id FROM profiles WHERE personal_user_id = 'legacy-anonymous'",
      ),
    ).toHaveLength(1);
    expect(
      db().first("SELECT 1 FROM auth WHERE method = 'password'"),
    ).toBeNull();
    const status = await request(accountApp).get('/needs-bootstrap');
    expect(status.body.data).toMatchObject({
      hasAccounts: true,
      needsClaim: false,
    });
  });
});

describe('a server that used OpenID', () => {
  it('refuses every sign-up until the operator moves it over', async () => {
    db().mutate(
      "INSERT INTO auth (method, display_name, extra_data, active) VALUES ('openid', 'OpenID', '{}', 1)",
    );
    const status = await request(accountApp).get('/needs-bootstrap');
    const res = await signUp('stranger@example.com');

    expect(status.body.data).toMatchObject({
      hasAccounts: false,
      needsClaim: false,
      needsOperator: true,
    });
    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('needs-operator');
    expect(credentialedUserIds()).toHaveLength(0);
  });
});

describe('log in', () => {
  it('returns a new session for the right password, ignoring email case', async () => {
    await signUp('ada@example.com');
    const res = await logIn(' ADA@example.com');

    expect(res.statusCode).toBe(200);
    const me = await request(protectedApp)
      .get('/me')
      .set('X-Actual-Token', res.body.data.token);
    expect(me.statusCode).toBe(200);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await signUp('ada@example.com');
    const wrong = await logIn('ada@example.com', OTHER_PASSWORD);
    const unknown = await logIn('nobody@example.com');

    expect(wrong.statusCode).toBe(400);
    expect(unknown.statusCode).toBe(400);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.reason).toBe('invalid-login');
  });

  it('refuses a disabled user', async () => {
    const res = await signUp('ada@example.com');
    const me = await request(protectedApp)
      .get('/me')
      .set('X-Actual-Token', res.body.data.token);
    db().mutate('UPDATE users SET enabled = 0 WHERE id = ?', [me.body.userId]);

    expect((await logIn('ada@example.com')).statusCode).toBe(400);
    const again = await request(protectedApp)
      .get('/me')
      .set('X-Actual-Token', res.body.data.token);
    expect(again.statusCode).toBe(401);
  });

  it('rate limits failed attempts', async () => {
    for (let i = 0; i < 5; i++) {
      await logIn('ada@example.com', 'wrong password!!');
    }
    const res = await logIn('ada@example.com', 'wrong password!!');
    expect(res.statusCode).toBe(429);
    // Failed log-ins do not lock out sign-up from the same address.
    const signUpRes = await signUp('grace@example.com');
    expect(signUpRes.statusCode).toBe(200);
  });

  it('keeps the shared-password, header and OpenID logins off', async () => {
    const bootstrap = await request(accountApp)
      .post('/bootstrap')
      .send({ password: 'some long password' });
    const legacy = await request(accountApp)
      .post('/login')
      .send({ password: 'some long password', loginMethod: 'password' });

    expect(bootstrap.statusCode).toBe(410);
    expect(bootstrap.body.reason).toBe('legacy-login-disabled');
    expect(legacy.statusCode).toBe(400);
    expect(
      db().first("SELECT 1 FROM auth WHERE method = 'password'"),
    ).toBeNull();
  });
});

describe('sessions', () => {
  async function session() {
    const res = await signUp('ada@example.com');
    return res.body.data.token as string;
  }

  it('refuses a missing, unknown or raw stored token', async () => {
    const token = await session();
    const stored = hashSessionToken(token);

    for (const value of [undefined, 'not-a-token', stored]) {
      const req = request(protectedApp).get('/me');
      const res = value ? await req.set('X-Actual-Token', value) : await req;
      expect(res.statusCode).toBe(401);
    }
  });

  it('refuses an expired session', async () => {
    const token = await session();
    db().mutate('UPDATE sessions SET expires_at = ? WHERE token = ?', [
      Math.floor(Date.now() / 1000) - 1,
      hashSessionToken(token),
    ]);

    const res = await request(protectedApp)
      .get('/me')
      .set('X-Actual-Token', token);
    expect(res.statusCode).toBe(401);
  });

  it('expires after 30 days and renews when used in the second half', async () => {
    const token = await session();
    const now = Math.floor(Date.now() / 1000);
    const stored = () =>
      db().first('SELECT expires_at FROM sessions WHERE token = ?', [
        hashSessionToken(token),
      ]).expires_at as number;

    expect(SESSION_TTL_SECONDS).toBe(30 * 24 * 60 * 60);
    expect(Math.abs(stored() - (now + SESSION_TTL_SECONDS))).toBeLessThan(5);

    db().mutate('UPDATE sessions SET expires_at = ? WHERE token = ?', [
      now + 60,
      hashSessionToken(token),
    ]);
    await request(protectedApp).get('/me').set('X-Actual-Token', token);
    expect(Math.abs(stored() - (now + SESSION_TTL_SECONDS))).toBeLessThan(5);
  });

  it('ends the session on log out', async () => {
    const token = await session();
    const out = await request(accountApp).post('/logout').send({ token });

    expect(out.statusCode).toBe(200);
    expect(getSession(token)).toBeNull();
  });
});

describe('changing and resetting the password', () => {
  it('needs the current password and ends every other session', async () => {
    const first = (await signUp('ada@example.com')).body.data.token;
    const second = (await logIn('ada@example.com')).body.data.token;

    const wrong = await request(accountApp)
      .post('/change-password')
      .set('X-Actual-Token', first)
      .send({ currentPassword: 'not the password', password: OTHER_PASSWORD });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.body.reason).toBe('invalid-current-password');

    const res = await request(accountApp)
      .post('/change-password')
      .set('X-Actual-Token', first)
      .send({ currentPassword: PASSWORD, password: OTHER_PASSWORD });

    expect(res.statusCode).toBe(200);
    expect(getSession(first)).toBeNull();
    expect(getSession(second)).toBeNull();
    expect(getSession(res.body.data.token)).toBeTruthy();
    expect((await logIn('ada@example.com')).statusCode).toBe(400);
    expect((await logIn('ada@example.com', OTHER_PASSWORD)).statusCode).toBe(
      200,
    );
  });

  it('refuses an oversized current password without checking it', async () => {
    const token = (await signUp('ada@example.com')).body.data.token;
    const res = await request(accountApp)
      .post('/change-password')
      .set('X-Actual-Token', token)
      .send({
        currentPassword: PASSWORD + 'x'.repeat(1024),
        password: OTHER_PASSWORD,
      });
    expect(res.statusCode).toBe(400);
    expect(res.body.reason).toBe('invalid-current-password');
  });

  it('refuses a change without a session', async () => {
    const res = await request(accountApp)
      .post('/change-password')
      .send({ currentPassword: PASSWORD, password: OTHER_PASSWORD });
    expect(res.statusCode).toBe(401);
  });

  it('resets from the server and ends every session', async () => {
    const token = (await signUp('ada@example.com')).body.data.token;

    expect(await resetPassword('ADA@example.com', OTHER_PASSWORD)).toEqual({});
    expect(getSession(token)).toBeNull();
    expect((await logIn('ada@example.com', OTHER_PASSWORD)).statusCode).toBe(
      200,
    );
    expect(await resetPassword('nobody@example.com', OTHER_PASSWORD)).toEqual({
      error: 'account-not-found',
    });
    expect(await resetPassword('ada@example.com', 'short')).toEqual({
      error: 'invalid-password',
    });
  });
});
