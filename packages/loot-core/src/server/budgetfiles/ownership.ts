import * as asyncStorage from '#platform/server/asyncStorage';
import * as fs from '#platform/server/fs';
import { logger } from '#platform/server/log';

/**
 * Local budget copies belong to the account that was signed in when they
 * were created, downloaded or first opened. The tag hides a copy from other
 * accounts on the same device; it does not encrypt it.
 */
export function isBudgetVisibleTo(
  ownerId: string | undefined,
  currentUserId: string | null | undefined,
): boolean {
  if (!currentUserId) {
    return !ownerId;
  }
  return ownerId === currentUserId;
}

export async function getCurrentAccountUserId(): Promise<string | null> {
  return (await asyncStorage.getItem('account-user-id')) ?? null;
}

/**
 * Gives every untagged local budget to `userId`. Runs at sign-in, so copies
 * made before accounts existed go to the first account that signs in.
 */
export async function claimUntaggedBudgets(userId: string): Promise<void> {
  const documentDir = fs.getDocumentDir();
  const names = await fs.listDir(documentDir);
  for (const name of names) {
    const metadataPath = fs.join(documentDir, name, 'metadata.json');
    if (!(await fs.exists(metadataPath))) {
      continue;
    }
    try {
      const metadata = JSON.parse(await fs.readFile(metadataPath));
      if (!metadata.accountUserId) {
        metadata.accountUserId = userId;
        await fs.writeFile(metadataPath, JSON.stringify(metadata));
      }
    } catch (e) {
      logger.log('Could not claim local budget ' + name, e);
    }
  }
}
