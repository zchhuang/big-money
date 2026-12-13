import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

// AAD binds each encrypted value to its budget, Item, and record identity.
// The master key lives outside SQLite and must be backed up separately.
export function createVault(key: Buffer) {
  if (key.length !== 32) {
    throw new Error('Plaid encryption requires a 32-byte key');
  }
  return {
    seal(value: unknown, context: string): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(context));
      const data = Buffer.concat([
        cipher.update(JSON.stringify(value), 'utf8'),
        cipher.final(),
      ]);
      return [
        'v1',
        iv.toString('base64'),
        cipher.getAuthTag().toString('base64'),
        data.toString('base64'),
      ].join('.');
    },
    open(value: string, context: string): unknown {
      const [version, iv, tag, data] = value.split('.');
      if (version !== 'v1' || !iv || !tag || !data) {
        throw new Error('Invalid Plaid ciphertext');
      }
      // A wrong key, a value moved to another record (AAD), tampering, or
      // a bad tag all fail the same way, without OpenSSL's text.
      try {
        const cipher = createDecipheriv(
          'aes-256-gcm',
          key,
          Buffer.from(iv, 'base64'),
        );
        cipher.setAAD(Buffer.from(context));
        cipher.setAuthTag(Buffer.from(tag, 'base64'));
        return JSON.parse(
          Buffer.concat([
            cipher.update(Buffer.from(data, 'base64')),
            cipher.final(),
          ]).toString('utf8'),
        );
      } catch {
        throw new Error('Invalid Plaid ciphertext');
      }
    },
    /**
     * A keyed, one-way digest of `value`: the same value and context give
     * the same digest, and nothing gives the value back. The key is derived
     * from the master key for `context` alone, so a digest made for one
     * context (a profile's alert keys) says nothing about another.
     */
    digest(value: string, context: string): string {
      const derived = Buffer.from(
        hkdfSync('sha256', key, Buffer.alloc(0), `digest:${context}`, 32),
      );
      return createHmac('sha256', derived).update(value).digest('base64url');
    },
  };
}
