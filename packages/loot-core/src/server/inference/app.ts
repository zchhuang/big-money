// AI settings and the connection test (W11): calls to the sync server's
// /inference routes. They belong to the signed-in person's financial profile,
// not to a budget, so only the session token is sent. The model itself is
// only ever called by the server.
import * as asyncStorage from '#platform/server/asyncStorage';
import { createApp } from '#server/app';
import { PostError } from '#server/errors';
import { getJSON, patch, post } from '#server/post';
import { getServer } from '#server/server-config';
import type { AiSettings, AiSettingsChange, AiTestResult } from '#types/models';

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

async function getAiSettings() {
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

export type InferenceHandlers = {
  'inference-settings-get': typeof getAiSettings;
  'inference-settings-set': typeof setAiSettings;
  'inference-test': typeof testAi;
};

export const app = createApp<InferenceHandlers>();
app.method('inference-settings-get', getAiSettings);
app.method('inference-settings-set', setAiSettings);
app.method('inference-test', testAi);
