import type {
  Answer,
  AskPrivacy,
  AskSend,
} from '@actual-app/core/shared/ask/models';
import { ask } from '@actual-app/core/shared/ask/questions';

import { getMetaDir, readCacheState } from '#cache';
import type { CliGlobalOpts } from '#config';
import { resolveConfig } from '#config';
import { withConnection } from '#connection';

const READ_KEY_PREFIX = 'bmread_';

/**
 * Refuses a login. With one, opening a budget posts the payments that are due,
 * and an assistant would hold the right to change everything.
 */
export async function requireReadKey(globalOpts: CliGlobalOpts) {
  const { sessionToken, syncId } = await resolveConfig(globalOpts);
  if (!sessionToken?.startsWith(READ_KEY_PREFIX)) {
    throw new Error(
      'This needs a read-only key, not a login. Make one in Settings, under Assistant access, and give its file in ACTUAL_READ_KEY_FILE.',
    );
  }
  if (!syncId) {
    throw new Error(
      'Which budget? Set ACTUAL_SYNC_ID to the groupId that "actual budgets list" shows.',
    );
  }
}

/** Opens the budget, answers one question, and closes it again. */
export async function askBudget(
  globalOpts: CliGlobalOpts,
  question: { question: string; args?: object; privacy: AskPrivacy },
): Promise<Answer> {
  await requireReadKey(globalOpts);
  return withConnection(
    globalOpts,
    async ({ dataDir, syncId = '' }, engine) => {
      const send: AskSend = (name, args) => engine.send(name, args);
      const state = readCacheState(getMetaDir(dataDir, syncId));
      return ask(send, {
        ...question,
        syncedAt: state ? new Date(state.lastSyncedAt).toISOString() : null,
      });
    },
    { mutates: false },
  );
}
