import { v4 as uuidv4 } from 'uuid';

import { getAccountDb } from '#account-db';

import type { AccountStatus, Credential, Invite } from './models';
import { ACCOUNT_AUTH_METHOD, SESSION_TTL_SECONDS } from './models';
import { createSessionToken, hashSessionToken } from './tokens';

type CredentialRow = {
  user_id: string;
  email: string;
  password_hash: string;
};

// An invite counts only while whoever made it may still invite: the operator
// (no creator) or an enabled admin. Disabling or demoting the owner ends the
// invites they made.
const INVITER_STILL_OWNER = `(created_by IS NULL OR EXISTS (
  SELECT 1 FROM users WHERE users.id = invites.created_by
    AND users.enabled = 1 AND users.role = 'ADMIN'))`;

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function toCredential(
  row: CredentialRow | null | undefined,
): Credential | undefined {
  return row
    ? {
        userId: row.user_id,
        email: row.email,
        passwordHash: row.password_hash,
      }
    : undefined;
}

// SQL for accounts and sessions only. The service owns the rules.
export function createAuthRepository() {
  const db = getAccountDb();
  return {
    atomic<T>(operation: () => T): T {
      return db.transaction(operation);
    },
    status(): AccountStatus {
      const hasAccounts = !!db.first('SELECT 1 FROM user_credentials LIMIT 1');
      const needsClaim = !hasAccounts && !!this.claimable();
      // A server set up before accounts that cannot be claimed with the shared
      // password (for example one that used OpenID): a stranger's sign-up
      // would become its admin, so the operator has to move it over first.
      const needsOperator =
        !hasAccounts && !needsClaim && !!db.first('SELECT 1 FROM auth LIMIT 1');
      return {
        hasAccounts,
        needsClaim,
        needsOperator,
        inviteRequired: hasAccounts,
      };
    },
    // The shared password and the anonymous user it signs in as, when a
    // server from before accounts still signs in with them. A server that
    // moved on to OpenID keeps the password row (inactive) and that user, but
    // its data now belongs to OpenID users, so it is not claimable.
    claimable(): { userId: string; legacyHash: string } | undefined {
      if (db.first("SELECT 1 FROM auth WHERE method = 'openid'")) {
        return undefined;
      }
      const auth = db.first(
        "SELECT extra_data FROM auth WHERE method = 'password' AND active = 1",
      );
      const user = db.first(
        "SELECT id FROM users WHERE user_name = '' ORDER BY owner DESC LIMIT 1",
      );
      return auth?.extra_data && user
        ? { userId: user.id, legacyHash: auth.extra_data }
        : undefined;
    },
    credentialByEmail(email: string) {
      return toCredential(
        db.first(
          `SELECT user_credentials.user_id, user_credentials.email, user_credentials.password_hash
           FROM user_credentials JOIN users ON users.id = user_credentials.user_id
           WHERE user_credentials.email = ? AND users.enabled = 1`,
          [email],
        ),
      );
    },
    credentialByUser(userId: string) {
      return toCredential(
        db.first(
          'SELECT user_id, email, password_hash FROM user_credentials WHERE user_id = ?',
          [userId],
        ),
      );
    },
    emailTaken(email: string) {
      return !!db.first('SELECT 1 FROM user_credentials WHERE email = ?', [
        email,
      ]);
    },
    createUser(email: string, passwordHash: string): string {
      const userId = uuidv4();
      const first = !db.first('SELECT 1 FROM user_credentials LIMIT 1');
      db.mutate(
        'INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES (?, ?, ?, 1, ?, ?)',
        [userId, email, email, first ? 1 : 0, first ? 'ADMIN' : 'BASIC'],
      );
      this.insertCredential(userId, email, passwordHash);
      return userId;
    },
    // Gives the anonymous user an email and password, keeping its id so every
    // file, Item and record it owns stays with it, and retires the shared
    // password so it can no longer sign anyone in.
    claimUser(userId: string, email: string, passwordHash: string) {
      db.mutate(
        "UPDATE users SET user_name = ?, display_name = ?, enabled = 1, owner = 1, role = 'ADMIN' WHERE id = ?",
        [email, email, userId],
      );
      this.insertCredential(userId, email, passwordHash);
      db.mutate("DELETE FROM auth WHERE method = 'password'");
      db.mutate('DELETE FROM sessions WHERE user_id = ?', [userId]);
    },
    insertCredential(userId: string, email: string, passwordHash: string) {
      const at = new Date().toISOString();
      db.mutate(
        'INSERT INTO user_credentials (user_id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
        [userId, email, passwordHash, at, at],
      );
    },
    // Replaces the hash only if it is still the one the caller verified, so a
    // concurrent change is not silently overwritten.
    replaceHash(userId: string, expected: string, passwordHash: string) {
      return (
        db.mutate(
          'UPDATE user_credentials SET password_hash = ?, updated_at = ? WHERE user_id = ? AND password_hash = ?',
          [passwordHash, new Date().toISOString(), userId, expected],
        ).changes === 1
      );
    },
    createInvite(createdBy: string | null, ttlSeconds: number): Invite {
      const token = createSessionToken();
      const now = nowSeconds();
      const expiresAt = now + ttlSeconds;
      db.mutate(
        'INSERT INTO invites (token_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?)',
        [hashSessionToken(token), createdBy, now, expiresAt],
      );
      return { token, expiresAt };
    },
    inviteUsable(token: string) {
      return !!db.first(
        `SELECT 1 FROM invites WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND ${INVITER_STILL_OWNER}`,
        [hashSessionToken(token), nowSeconds()],
      );
    },
    // Ends every unused invite; returns how many there were.
    revokeInvites(): number {
      return db.mutate('DELETE FROM invites WHERE used_at IS NULL').changes;
    },
    // Marks the invite used by the new account, only if it is still unused
    // and unexpired, so it can admit one sign-up at most.
    useInvite(token: string, userId: string) {
      const now = nowSeconds();
      return (
        db.mutate(
          `UPDATE invites SET used_at = ?, used_by = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND ${INVITER_STILL_OWNER}`,
          [now, userId, hashSessionToken(token), now],
        ).changes === 1
      );
    },
    createSession(userId: string): string {
      const token = createSessionToken();
      db.mutate(
        'INSERT INTO sessions (token, expires_at, user_id, auth_method) VALUES (?, ?, ?, ?)',
        [
          hashSessionToken(token),
          nowSeconds() + SESSION_TTL_SECONDS,
          userId,
          ACCOUNT_AUTH_METHOD,
        ],
      );
      db.mutate(
        'DELETE FROM sessions WHERE expires_at <> -1 AND expires_at < ?',
        [nowSeconds()],
      );
      return token;
    },
    deleteSession(token: string) {
      db.mutate('DELETE FROM sessions WHERE token = ?', [
        hashSessionToken(token),
      ]);
    },
    deleteUserSessions(userId: string) {
      db.mutate('DELETE FROM sessions WHERE user_id = ?', [userId]);
    },
    renewSession(hashedToken: string) {
      db.mutate('UPDATE sessions SET expires_at = ? WHERE token = ?', [
        nowSeconds() + SESSION_TTL_SECONDS,
        hashedToken,
      ]);
    },
  };
}
