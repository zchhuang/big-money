import { generateX25519Identity, identityToRecipient } from 'age-encryption';

// The server backup key (W8.2 M2.1), made here in the app so the private key
// never reaches the server, the network or a log. The owner saves the file;
// only its public half is sent. Nothing here stores it: once the step closes,
// the app holds no reference to it.

export type BackupKey = {
  /** The age public key (age1…), the only part the server gets. */
  recipient: string;
  /** age-keygen's file format, as the server's backup:keygen writes it. */
  fileText: string;
};

/**
 * Only in a secure context (HTTPS, localhost, the desktop app). Over plain
 * HTTP, the page that would make the key could have been changed on the
 * way, and WebCrypto is missing anyway; no weaker path is offered.
 */
export function canMakeBackupKey(
  scope: { isSecureContext?: boolean; crypto?: Crypto } = globalThis,
): boolean {
  return scope.isSecureContext === true && Boolean(scope.crypto?.subtle);
}

export async function makeBackupKey(now = new Date()): Promise<BackupKey> {
  if (!canMakeBackupKey()) throw new Error('insecure-context');
  const identity = await generateX25519Identity();
  const recipient = await identityToRecipient(identity);
  return {
    recipient,
    fileText: `# created: ${now.toISOString()}\n# public key: ${recipient}\n${identity}\n`,
  };
}
