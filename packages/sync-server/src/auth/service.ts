import { getAccountDb } from '#account-db';
import { hashPassword, verifyPassword } from '#accounts/password';
import { createProfileService } from '#profiles/service';
import { createReadKeyRepository } from '#read-keys/repository';

import type { AccountStatus, AuthResult, Invite } from './models';
import {
  ACCOUNT_AUTH_METHOD,
  INVITE_TTL_SECONDS,
  isAcceptablePassword,
  MAX_INVITE_LENGTH,
  MAX_INVITE_TTL_SECONDS,
  MAX_PASSWORD_LENGTH,
  normalizeEmail,
  SESSION_RENEW_AFTER_SECONDS,
  SESSION_TTL_SECONDS,
} from './models';
import { createAuthRepository } from './repository';

type TokenResult = AuthResult<{ token: string }>;

// Verified against when the email is unknown, so a failed login takes about
// as long whether or not the account exists.
// Computed at load, so the first unknown-email login is not slower.
const decoyHash = hashPassword('big-money-decoy-password');

export function accountStatus(): AccountStatus {
  return createAuthRepository().status();
}

// Creates a single-use invite to sign up. The caller shows the token once;
// only its hash is kept. `createdBy` is empty when the operator makes it.
export function createInvite({
  createdBy = null,
  ttlSeconds = INVITE_TTL_SECONDS,
}: {
  createdBy?: string | null;
  ttlSeconds?: number;
}): Invite {
  const ttl = Math.min(
    Math.max(Math.floor(ttlSeconds), 60),
    MAX_INVITE_TTL_SECONDS,
  );
  return createAuthRepository().createInvite(createdBy, ttl);
}

// For the operator: ends every unused invite.
export function revokeInvites(): number {
  return createAuthRepository().revokeInvites();
}

function toInvite(value: unknown): string | undefined {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_INVITE_LENGTH
    ? value
    : undefined;
}

// The first sign-up claims the server and becomes its owner. After that,
// sign-up is closed: every new account needs an unused, unexpired invite.
export async function signUp(
  emailInput: unknown,
  password: unknown,
  legacyPassword: unknown,
  inviteInput?: unknown,
): Promise<TokenResult> {
  const email = normalizeEmail(emailInput);
  if (!email) return { error: 'invalid-email' };
  if (!isAcceptablePassword(password)) return { error: 'invalid-password' };

  const repository = createAuthRepository();
  const status = repository.status();
  if (status.needsOperator) return { error: 'needs-operator' };
  const invite = toInvite(inviteInput);
  // Checked before hashing, and before the email, so a stranger learns
  // nothing and costs the server no argon2 run.
  if (status.inviteRequired) {
    if (!invite) return { error: 'invite-required' };
    if (!repository.inviteUsable(invite)) return { error: 'invalid-invite' };
  }
  const claim = status.needsClaim ? repository.claimable() : undefined;
  if (
    claim &&
    !(
      typeof legacyPassword === 'string' &&
      legacyPassword.length <= MAX_PASSWORD_LENGTH &&
      (await verifyPassword(legacyPassword, claim.legacyHash))
    )
  ) {
    return { error: 'claim-password-required' };
  }
  const passwordHash = await hashPassword(password);

  return repository.atomic((): TokenResult => {
    // Re-read inside the transaction: a sign-up that raced this one may
    // already have claimed the server or used the invite.
    const current = repository.status();
    if (current.needsOperator) return { error: 'needs-operator' };
    if (current.inviteRequired) {
      if (!invite) return { error: 'invite-required' };
      if (!repository.inviteUsable(invite)) return { error: 'invalid-invite' };
    }
    if (repository.emailTaken(email)) return { error: 'email-taken' };
    let userId: string;
    if (current.inviteRequired && invite) {
      userId = repository.createUser(email, passwordHash);
      if (!repository.useInvite(invite, userId)) {
        throw new Error('invite was used during sign-up');
      }
    } else if (claim) {
      if (!current.needsClaim) return { error: 'claim-password-required' };
      repository.claimUser(claim.userId, email, passwordHash);
      userId = claim.userId;
    } else {
      if (current.needsClaim) return { error: 'claim-password-required' };
      userId = repository.createUser(email, passwordHash);
    }
    // Same transaction: an account never exists without its personal profile
    // (docs/big-money/PROFILES.md).
    createProfileService(getAccountDb().db).ensurePersonalProfile(userId);
    return { token: repository.createSession(userId) };
  });
}

export async function logIn(
  emailInput: unknown,
  password: unknown,
): Promise<TokenResult> {
  const email = normalizeEmail(emailInput);
  const repository = createAuthRepository();
  const credential = email ? repository.credentialByEmail(email) : undefined;
  // An oversized password is checked as an empty one: it can never match,
  // and argon2 is not run on megabytes of input.
  const candidate =
    typeof password === 'string' && password.length <= MAX_PASSWORD_LENGTH
      ? password
      : '';
  const verified = await verifyPassword(
    candidate,
    credential?.passwordHash ?? (await decoyHash),
  );
  if (!credential || !verified) return { error: 'invalid-login' };
  return repository.atomic((): TokenResult => {
    // A password change while this login was verifying wins.
    if (
      repository.credentialByUser(credential.userId)?.passwordHash !==
      credential.passwordHash
    ) {
      return { error: 'invalid-login' };
    }
    return { token: repository.createSession(credential.userId) };
  });
}

export function logOut(token: string) {
  createAuthRepository().deleteSession(token);
}

// Ends every session of the user, including the caller's, and every read-only
// key, and returns a new session for the caller.
export async function changePassword(
  userId: string,
  currentPassword: unknown,
  password: unknown,
): Promise<TokenResult> {
  const repository = createAuthRepository();
  const credential = repository.credentialByUser(userId);
  if (
    !credential ||
    typeof currentPassword !== 'string' ||
    currentPassword.length > MAX_PASSWORD_LENGTH ||
    !(await verifyPassword(currentPassword, credential.passwordHash))
  ) {
    return { error: 'invalid-current-password' };
  }
  if (!isAcceptablePassword(password)) return { error: 'invalid-password' };
  const passwordHash = await hashPassword(password);
  return repository.atomic((): TokenResult => {
    if (
      !repository.replaceHash(userId, credential.passwordHash, passwordHash)
    ) {
      return { error: 'invalid-current-password' };
    }
    repository.deleteUserSessions(userId);
    createReadKeyRepository().removeAll(userId);
    return { token: repository.createSession(userId) };
  });
}

// For the server operator: sets a new password without the old one and ends
// every session and read-only key of the account.
export async function resetPassword(
  emailInput: unknown,
  password: unknown,
): Promise<AuthResult> {
  const email = normalizeEmail(emailInput);
  if (!isAcceptablePassword(password)) return { error: 'invalid-password' };
  const repository = createAuthRepository();
  const credential = email ? repository.credentialByEmail(email) : undefined;
  if (!credential) return { error: 'account-not-found' };
  const passwordHash = await hashPassword(password);
  return repository.atomic((): AuthResult => {
    if (
      !repository.replaceHash(
        credential.userId,
        credential.passwordHash,
        passwordHash,
      )
    ) {
      return { error: 'account-not-found' };
    }
    repository.deleteUserSessions(credential.userId);
    createReadKeyRepository().removeAll(credential.userId);
    return {};
  });
}

// Extends an account session that is in the second half of its term.
export function renewIfDue(session: {
  token: string;
  expires_at: number;
  auth_method: string | null;
}) {
  if (session.auth_method !== ACCOUNT_AUTH_METHOD) return;
  const remaining = session.expires_at - Math.floor(Date.now() / 1000);
  if (remaining < SESSION_TTL_SECONDS - SESSION_RENEW_AFTER_SECONDS) {
    createAuthRepository().renewSession(session.token);
  }
}
