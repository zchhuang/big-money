import { open } from 'node:fs/promises';

import { generateX25519Identity, identityToRecipient } from 'age-encryption';

// The backup key pair. The private key is written once, to a file the owner
// names (mode 0600), to be moved into their password manager and printed.
// Only the public key is ever configured on the server. X25519, so the
// standard `age` tool can open the backups too.

export async function generateBackupKey(): Promise<{
  identity: string;
  recipient: string;
}> {
  const identity = await generateX25519Identity();
  return { identity, recipient: await identityToRecipient(identity) };
}

/** Writes a new key in age-keygen's file format. Refuses an existing file. */
export async function writeBackupKey(
  path: string,
  now = new Date(),
): Promise<string> {
  const { identity, recipient } = await generateBackupKey();
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(
      `# created: ${now.toISOString()}\n# public key: ${recipient}\n${identity}\n`,
    );
  } finally {
    await handle.close();
  }
  return recipient;
}
