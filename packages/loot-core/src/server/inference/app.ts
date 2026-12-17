// AI settings, the connection test and category answers (W11): calls to the sync server's
// /inference routes. They belong to the signed-in person's financial profile,
// not to a budget, so only the session token is sent. The model itself is
// only ever called by the server.
import * as asyncStorage from '#platform/server/asyncStorage';
import { createApp } from '#server/app';
import { PostError } from '#server/errors';
import { getJSON, patch, post } from '#server/post';
import { getServer } from '#server/server-config';
import type {
  AiAppReport,
  AiCategories,
  AiNames,
  AiSettings,
  AiSettingsChange,
  AiTestResult,
} from '#types/models';

type Result<T> = { data: T } | { error: string };

async function call<T>(
  send: (url: string, headers: Record<string, string>) => Promise<T>,
): Promise<Result<T>> {
  const token = await asyncStorage.getItem('user-token');
  if (!token) return { error: 'unauthorized' };
  const server = getServer();
  if (!server) return { error: 'no-server' };
  try {
    const data = await send(`${server.BASE_SERVER}/inference`, {
      'X-ACTUAL-TOKEN': token,
    });
    return { data };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
}

export async function getAiSettings() {
  return call<AiSettings>((url, headers) =>
    getJSON(`${url}/settings`, headers),
  );
}

/** Changes the settings, all of it or none; a refusal comes back as its reason. */
async function setAiSettings(change: AiSettingsChange) {
  return call<AiSettings>((url, headers) =>
    patch(`${url}/settings`, change, headers),
  );
}

/** Asks the chosen model one fixed question, with nothing of the owner's. */
async function testAi() {
  return call<AiTestResult>((url, headers) => post(`${url}/test`, {}, headers));
}

/**
 * Asks which of `categories` (names) each bank transaction belongs in. The
 * server looks the transactions up itself and decides what a model is told.
 */
export async function askAiCategories(request: {
  transactions: string[];
  categories: string[];
  /** Names the budget could add; one can be the answer when no category fits. */
  addable: string[];
}) {
  return call<AiCategories>((url, headers) =>
    post(`${url}/categorize`, request, headers),
  );
}

/**
 * Asks what to call the business behind each bank transaction. Here too the
 * server decides which of them a model is told about.
 */
export async function askAiNames(transactions: string[]) {
  return call<AiNames>((url, headers) =>
    post(`${url}/suggest-names`, { transactions }, headers),
  );
}

/**
 * Tells the server's log how a round went here. Nothing waits for it, and a
 * server that is away or does not know the route changes nothing.
 */
export function reportAi(report: AiAppReport) {
  void call((url, headers) => post(`${url}/app-report`, report, headers)).catch(
    () => undefined,
  );
}

export type InferenceHandlers = {
  'inference-settings-get': typeof getAiSettings;
  'inference-settings-set': typeof setAiSettings;
  'inference-test': typeof testAi;
};

export const app = createApp<InferenceHandlers>();
app.method('inference-settings-get', getAiSettings);
app.method('inference-settings-set', setAiSettings);
app.method('inference-test', testAi);
