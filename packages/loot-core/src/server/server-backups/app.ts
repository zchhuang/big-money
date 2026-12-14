// The server owner's backup settings (W8.2 M2.1): calls to the sync
// server's owner-only /backups routes. They belong to the server, not to a
// budget, so only the session token is sent.
import * as asyncStorage from '#platform/server/asyncStorage';
import { createApp } from '#server/app';
import { PostError } from '#server/errors';
import { getJSON, post } from '#server/post';
import { getServer } from '#server/server-config';
import type { ServerBackupSettings } from '#types/models';

type Result = { data: ServerBackupSettings } | { error: string };

async function call(
  send: (url: string, headers: Record<string, string>) => Promise<unknown>,
): Promise<Result> {
  const token = await asyncStorage.getItem('user-token');
  if (!token) return { error: 'unauthorized' };
  const server = getServer();
  if (!server) return { error: 'no-server' };
  try {
    const data = (await send(`${server.BASE_SERVER}/backups`, {
      'X-ACTUAL-TOKEN': token,
    })) as ServerBackupSettings;
    return { data };
  } catch (error) {
    if (error instanceof PostError) return { error: error.reason };
    throw error;
  }
}

/** The settings, or `not-owner` for anyone but the server owner. */
async function getServerBackups(): Promise<Result> {
  return call((url, headers) => getJSON(`${url}/settings`, headers));
}

/**
 * Saves the public key the app made; the private key never leaves the app.
 * `replace` is the owner's confirmed choice to replace the current key.
 */
async function saveServerBackupKey({
  recipient,
  replace = false,
}: {
  recipient: string;
  replace?: boolean;
}): Promise<Result> {
  return call((url, headers) =>
    post(`${url}/key`, { recipient, replace }, headers),
  );
}

async function setServerBackupsEnabled({
  enabled,
}: {
  enabled: boolean;
}): Promise<Result> {
  return call((url, headers) => post(`${url}/enabled`, { enabled }, headers));
}

export type ServerBackupsHandlers = {
  'server-backups-get': typeof getServerBackups;
  'server-backups-save-key': typeof saveServerBackupKey;
  'server-backups-set-enabled': typeof setServerBackupsEnabled;
};

export const app = createApp<ServerBackupsHandlers>();
app.method('server-backups-get', getServerBackups);
app.method('server-backups-save-key', saveServerBackupKey);
app.method('server-backups-set-enabled', setServerBackupsEnabled);
