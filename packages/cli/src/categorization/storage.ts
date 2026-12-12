import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { validateReviewState as validateState } from '@actual-app/core/shared/categorization/state';

import type { ReviewPersistence, ReviewState } from './types';

function scopeOf(parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function readState(filename: string, scope: string): ReviewState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filename, 'utf8'));
  } catch (error) {
    if (isMissing(error)) return null;
    throw new Error(`${String(error)} (${filename})`);
  }
  try {
    validateState(parsed, scope);
  } catch (error) {
    throw new Error(`${(error as Error).message} (${filename})`);
  }
  return parsed;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function renameIfPresent(from: string, to: string): boolean {
  try {
    renameSync(from, to);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

function writeState(filename: string, state: ReviewState): void {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(state), {
      flag: 'wx',
      mode: 0o600,
    });
    renameSync(temporary, filename);
  } finally {
    rmSync(temporary, { force: true });
  }
}

// Feedback from before it was kept per person has no owner. The first person
// to open the budget's feedback claims it: the unscoped file is renamed for
// them (so nobody else can), copied into their file, then kept as a backup
// that is never read again. A claim that stopped half way is finished by the
// same person only.
function claimUnscoped(
  directory: string,
  unscopedScope: string,
  filename: string,
  scope: string,
): ReviewState | null {
  const unscoped = join(directory, `categorization-${unscopedScope}.json`);
  const claiming = `${unscoped}.claiming-${scope}`;
  renameIfPresent(unscoped, claiming);
  const claimed = readState(claiming, unscopedScope);
  if (!claimed) return null;
  const state: ReviewState = { ...claimed, scope };
  writeState(filename, state);
  renameSync(claiming, `${unscoped}.claimed-${scope}`);
  return state;
}

// Callers hold the existing CLI budget lock for the entire read/modify/write.
// This sidecar stores IDs and decisions, not notes, email bodies or credentials.
// Feedback belongs to the signed-in person, not to their financial profile:
// corrections are personal (docs/big-money/PROFILES.md).
export function openReviewState(
  directory: string,
  serverUrl: string,
  syncId: string,
  userId: string,
): ReviewPersistence {
  if (!userId) {
    throw new Error('Categorization feedback needs a signed-in person');
  }
  const server = new URL(serverUrl).href;
  const scope = scopeOf([server, syncId, userId]);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = join(directory, `categorization-${scope}.json`);
  const unscopedScope = scopeOf([server, syncId]);
  const unscoped = `categorization-${unscopedScope}.json`;
  let earlierFeedback: ReviewPersistence['earlierFeedback'];
  let state = readState(filename, scope);
  if (state) {
    // A claim that stopped after writing this person's file: finish it.
    renameIfPresent(
      join(directory, `${unscoped}.claiming-${scope}`),
      join(directory, `${unscoped}.claimed-${scope}`),
    );
  } else {
    state = claimUnscoped(directory, unscopedScope, filename, scope);
    if (state) {
      earlierFeedback = 'claimed';
    } else {
      state = { version: 1, scope, entries: [], decisions: [] };
      if (
        readdirSync(directory).some(name => name.startsWith(`${unscoped}.`))
      ) {
        earlierFeedback = 'claimed-by-another';
      }
    }
  }
  return {
    state,
    earlierFeedback,
    save() {
      validateState(state, scope);
      writeState(filename, state);
    },
  };
}
