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
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function suggestion(value: unknown): boolean {
  return (
    record(value) &&
    typeof value.category === 'string' &&
    typeof value.confidence === 'number' &&
    Number.isFinite(value.confidence) &&
    value.confidence >= 0 &&
    value.confidence <= 1 &&
    typeof value.explanation === 'string' &&
    value.explanation.length <= 240 &&
    ['correction', 'local-model'].includes(String(value.source)) &&
    (value.model === undefined || typeof value.model === 'string') &&
    (value.promptVersion === undefined ||
      typeof value.promptVersion === 'string')
  );
}
function validateState(
  value: unknown,
  scope: string,
): asserts value is ReviewState {
  if (
    !record(value) ||
    value.version !== 1 ||
    value.scope !== scope ||
    !Array.isArray(value.entries) ||
    !Array.isArray(value.decisions)
  ) {
    throw new Error(
      'Invalid categorization state; restore its backup rather than resetting feedback.',
    );
  }
  for (const entry of value.entries) {
    if (
      !record(entry) ||
      typeof entry.transactionId !== 'string' ||
      typeof entry.fingerprint !== 'string' ||
      !['pending', 'suggested', 'rejected', 'retry', 'abstained'].includes(
        String(entry.state),
      ) ||
      !Number.isInteger(entry.attempts) ||
      Number(entry.attempts) < 0 ||
      (entry.retryAt !== undefined &&
        (typeof entry.retryAt !== 'number' ||
          !Number.isFinite(entry.retryAt))) ||
      (entry.suggestion !== undefined && !suggestion(entry.suggestion))
    ) {
      throw new Error('Invalid categorization review entry');
    }
  }
  for (const decision of value.decisions) {
    if (
      !record(decision) ||
      typeof decision.id !== 'string' ||
      typeof decision.transactionId !== 'string' ||
      typeof decision.account !== 'string' ||
      !(decision.payee === null || typeof decision.payee === 'string') ||
      !['income', 'expense'].includes(String(decision.direction)) ||
      !(decision.previous === null || typeof decision.previous === 'string') ||
      typeof decision.category !== 'string' ||
      typeof decision.fingerprint !== 'string' ||
      !['applying', 'applied', 'undoing', 'undone', 'conflicted'].includes(
        String(decision.status),
      ) ||
      typeof decision.createdAt !== 'string' ||
      (decision.suggestion !== undefined && !suggestion(decision.suggestion))
    ) {
      throw new Error('Invalid categorization decision');
    }
  }
}
