import { v4 as uuidv4 } from 'uuid';

import { createSessionToken, hashSessionToken } from '#auth/tokens';

import type { CreatedReadKey, ReadKey, ReadKeyError } from './models';
import {
  LAST_USED_STEP_SECONDS,
  MAX_READ_KEYS,
  normalizeReadKeyName,
  READ_KEY_AUTH_METHOD,
  READ_KEY_PREFIX,
} from './models';
import { createReadKeyRepository } from './repository';

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

export function listReadKeys(userId: string): ReadKey[] {
  return createReadKeyRepository().list(userId);
}

export function createReadKey(
  userId: string,
  nameInput: unknown,
): CreatedReadKey | { error: ReadKeyError } {
  const name = normalizeReadKeyName(nameInput);
  if (!name) return { error: 'invalid-read-key-name' };
  const repository = createReadKeyRepository();
  return repository.atomic(() => {
    if (repository.list(userId).length >= MAX_READ_KEYS) {
      return { error: 'too-many-read-keys' };
    }
    const key = READ_KEY_PREFIX + createSessionToken();
    const readKey: ReadKey = {
      id: uuidv4(),
      name,
      createdAt: nowSeconds(),
      lastUsedAt: null,
    };
    repository.insert(userId, readKey, hashSessionToken(key));
    return { ...readKey, key };
  });
}

export function removeReadKey(
  userId: string,
  id: string,
): { error?: ReadKeyError } {
  return createReadKeyRepository().remove(userId, id)
    ? {}
    : { error: 'read-key-not-found' };
}

/** What a request may act as with this key, or null for one that was removed. */
export function readKeySession(key: string) {
  const repository = createReadKeyRepository();
  const found = repository.find(hashSessionToken(key));
  if (!found) return null;
  const now = nowSeconds();
  if (
    found.lastUsedAt === null ||
    now - found.lastUsedAt >= LAST_USED_STEP_SECONDS
  ) {
    repository.touch(found.id, now);
  }
  return {
    user_id: found.userId,
    auth_method: READ_KEY_AUTH_METHOD,
    read_only: true,
  };
}
