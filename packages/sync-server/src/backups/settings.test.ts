import Database from 'better-sqlite3';

import { readBackupConfig } from './config';
import {
  applyBackupSettingsSchema,
  readStoredBackupSettings,
  resolveBackupSetup,
  storeBackupSettings,
} from './settings';

const ENV_KEY = 'age1envkeyfixture';
const APP_KEY = 'age1appkeyfixture';

function resolve(
  env: NodeJS.ProcessEnv,
  enabled = true,
  recipient: string | null = null,
) {
  return resolveBackupSetup(
    readBackupConfig(env),
    { enabled, recipient, keyChangedAt: null },
    '/data',
  );
}

describe('the backup setup', () => {
  it('is on by default, into the data folder, waiting for a key', () => {
    expect(resolve({})).toMatchObject({
      state: 'no-key',
      offBy: null,
      keyFrom: null,
      defaultFolder: true,
      config: { directory: '/data/backups', recipients: [] },
    });
  });

  it('runs with the key the app saved', () => {
    expect(resolve({}, true, APP_KEY)).toMatchObject({
      state: 'on',
      keyFrom: 'app',
      config: { recipients: [APP_KEY] },
    });
  });

  it('keeps an existing BACKUP_DIR and BACKUP_RECIPIENTS setup as it was, whatever the app stored', () => {
    expect(
      resolve(
        { BACKUP_DIR: '/mnt/disk', BACKUP_RECIPIENTS: ENV_KEY },
        true,
        APP_KEY,
      ),
    ).toMatchObject({
      state: 'on',
      keyFrom: 'env',
      defaultFolder: false,
      config: { directory: '/mnt/disk', recipients: [ENV_KEY] },
    });
  });

  it('is off by BACKUP=off whatever the app says, and by the app switch otherwise', () => {
    expect(resolve({ BACKUP: 'off' }, true, APP_KEY)).toMatchObject({
      state: 'off',
      offBy: 'env',
    });
    expect(resolve({ BACKUP: 'OFF ' })).toMatchObject({ offBy: 'env' });
    expect(resolve({}, false, APP_KEY)).toMatchObject({
      state: 'off',
      offBy: 'app',
    });
  });
});

describe('the stored backup settings', () => {
  it('read as on with no key before their table exists, and round-trip after', () => {
    const db = new Database(':memory:');
    expect(readStoredBackupSettings(db)).toEqual({
      enabled: true,
      recipient: null,
      keyChangedAt: null,
    });
    applyBackupSettingsSchema(db);
    storeBackupSettings(db, { recipient: APP_KEY });
    storeBackupSettings(db, { enabled: false });
    expect(readStoredBackupSettings(db)).toEqual({
      enabled: false,
      recipient: APP_KEY,
      keyChangedAt: null,
    });
    db.close();
  });
});
