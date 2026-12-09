import { createHash, randomBytes } from 'node:crypto';

// Session and invite tokens are 32 random bytes. The database keeps only a
// SHA-256 hash, so a copy of it cannot be replayed as a login or a sign-up.
export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
