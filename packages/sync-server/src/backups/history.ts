import { appendFile, readFile } from 'node:fs/promises';

import { isMissing } from './local-target';

// The server's own record of the backups it made, one line each:
// `<sha256>  <name>  <createdAt>`. It lives in the data directory, never in
// the backup folder: anyone with the public key can make a valid backup and
// its checksum file, so a backup is trusted only when the server that made it
// recorded its checksum here.

export async function recordBackup(
  historyPath: string,
  entry: { sha256: string; name: string; createdAt: string },
): Promise<void> {
  await appendFile(
    historyPath,
    `${entry.sha256}  ${entry.name}  ${entry.createdAt}\n`,
    { mode: 0o600 },
  );
}

/** Checksums recorded in any of the files; null when none of them exists. */
export async function readBackupHistory(
  historyPaths: string[],
): Promise<Set<string> | null> {
  let found = false;
  const hashes = new Set<string>();
  for (const path of historyPaths) {
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      if (isMissing(error)) continue;
      throw error;
    }
    found = true;
    for (const line of text.split('\n')) {
      const hash = line.split(/\s+/)[0];
      if (/^[0-9a-f]{64}$/.test(hash)) hashes.add(hash);
    }
  }
  return found ? hashes : null;
}
