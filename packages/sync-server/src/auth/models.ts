// Contracts and rules for Big Money's per-user accounts. No storage or HTTP.

export const MIN_PASSWORD_LENGTH = 12;
// argon2 hashes any length, so an upper bound keeps one request cheap.
export const MAX_PASSWORD_LENGTH = 1024;
export const MAX_EMAIL_LENGTH = 254;
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
// A session used in the second half of its life is extended to a full term.
export const SESSION_RENEW_AFTER_SECONDS = SESSION_TTL_SECONDS / 2;
export const ACCOUNT_AUTH_METHOD = 'account';
// How long an invite to sign up stays usable, unless its creator chooses.
export const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;
export const MAX_INVITE_TTL_SECONDS = 90 * 24 * 60 * 60;
export const MAX_INVITE_LENGTH = 256;

export type AuthError =
  | 'invalid-email'
  | 'invalid-password'
  | 'invalid-login'
  | 'invalid-current-password'
  | 'email-taken'
  | 'claim-password-required'
  | 'needs-operator'
  | 'invite-required'
  | 'invalid-invite'
  | 'account-not-found';

export type AuthResult<T = object> = T | { error: AuthError };

export type Credential = {
  userId: string;
  email: string;
  passwordHash: string;
};

export type AccountStatus = {
  hasAccounts: boolean;
  // The server still signs in with Actual's shared password (active, and no
  // OpenID ever configured) and has its anonymous user, so the first sign-up
  // must prove that password to take over the user's data.
  needsClaim: boolean;
  // The server was set up before accounts in a way sign-up cannot take over
  // (OpenID now or before, or a shared password that is inactive or has no
  // user). Sign-up is refused.
  needsOperator: boolean;
  // The server has an owner, so a sign-up needs an invite.
  inviteRequired: boolean;
};

export type Invite = { token: string; expiresAt: number };

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (
    email.length > MAX_EMAIL_LENGTH ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return null;
  }
  return email;
}

export function isAcceptablePassword(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= MIN_PASSWORD_LENGTH &&
    value.length <= MAX_PASSWORD_LENGTH
  );
}
