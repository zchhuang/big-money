// Runs the labelled set through the real layer (task, limits, adapters) on a
// throwaway database in memory, so that what is measured is what the app does.
// Nothing of the owner's is read: the transactions are invented.
import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';

import { createInference } from '#inference/index';
import { cleanName } from '#inference/merchants';
import type { Failure, ItemAnswer } from '#inference/models';
import {
  addInferenceNames,
  addInferenceSuggestions,
  addInferenceTables,
} from '#inference/schema';
import { createProfileSecretsSchema } from '#profiles/secrets';

import { score } from './score';
import type { Score } from './score';
import { CATEGORIES, LABELLED } from './transactions';

export type EvaluationTarget =
  | { provider: 'gemini'; model: string; key: string }
  | { provider: 'local'; model: string; address: string };

const CALLER = { profileId: 'evaluation', userId: 'evaluation' };

export async function evaluate(
  target: EvaluationTarget,
  options: { geminiUrl?: string } = {},
): Promise<{ score: Score; stopped: Failure | null }> {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, owner INTEGER, enabled INTEGER);
      CREATE TABLE profiles (id TEXT PRIMARY KEY, personal_user_id TEXT);
      INSERT INTO users VALUES ('evaluation', 1, 1);
      INSERT INTO profiles VALUES ('evaluation', 'evaluation');
    `);
    createProfileSecretsSchema(db);
    addInferenceTables(db);
    addInferenceSuggestions(db);
    addInferenceNames(db);
    const { settings, tasks } = createInference(
      db,
      randomBytes(32),
      CALLER,
      null,
      options,
    );
    if (target.provider === 'gemini') {
      settings.change({
        enabled: true,
        geminiKey: target.key,
        geminiModel: target.model,
      });
      // About this run's invented transactions only; the app's own setting is
      // in another database.
      settings.change({ freeMerchantConsent: true });
    } else {
      settings.change({
        enabled: true,
        provider: 'local',
        localAddress: target.address,
        localModel: target.model,
      });
    }

    const asked = LABELLED.map(({ name, money }) => ({
      business: cleanName(name),
      money,
    }));
    const { answers, stopped } = await tasks.runItems(
      'categorize',
      asked.flatMap(({ business, money }) =>
        business === null ? [] : [{ business, money }],
      ),
      { categories: [...CATEGORIES], addable: [] },
    );
    // A name with no word left is never sent, which is an abstention.
    let next = 0;
    const all = asked.map(({ business }): ItemAnswer<string> | null =>
      business === null ? { kind: 'abstained' } : answers[next++],
    );
    return { score: score(LABELLED, all), stopped };
  } finally {
    db.close();
  }
}
