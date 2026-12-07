import { createHash, randomBytes } from 'node:crypto';

// Session tokens are 32 random bytes. The sessions table keeps only a SHA-256
// hash, so a copy of the database cannot be replayed as a login.
export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
