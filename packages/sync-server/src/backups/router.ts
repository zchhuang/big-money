import type Database from 'better-sqlite3';
// The owner's backup settings in the app (W8.2 M2.1): read them, save the
// public key the app made, and turn backups on or off. Only the server owner,
// since backups hold everyone's data. Never a private key: a request with one
// is refused without storing or echoing it.
import type { Request, Response } from 'express';
import express from 'express';

import { validateSessionMiddleware } from '#util/middlewares';

import { checkRecipients } from './archive';
import { BackupError } from './models';
import { saveBackupKey, storeBackupSettings } from './settings';
import type { BackupSetup } from './settings';

/** What the settings screen shows: public facts only. */
export type BackupSettingsView = {
  state: BackupSetup['state'];
  offBy: BackupSetup['offBy'];
  keyFrom: BackupSetup['keyFrom'];
  /** The public key backups are encrypted to (age1…), to compare with the saved key. */
  recipient: string | null;
  defaultFolder: boolean;
  offsite: boolean;
};

export type BackupRouterDeps = {
  accountDb: () => Database.Database;
  /** The setup now: the environment, then what the owner stored. */
  setup: () => BackupSetup;
  offsite: () => boolean;
  /** After a change: reschedules backups and re-checks the owner's alert. */
  onChanged: () => void;
  now?: () => Date;
  log?: (line: string) => void;
};

function isServerOwner(db: Database.Database, userId: unknown): boolean {
  if (typeof userId !== 'string') return false;
  return (
    db
      .prepare('SELECT 1 FROM users WHERE id = ? AND owner = 1 AND enabled = 1')
      .get(userId) !== undefined
  );
}

export function backupSettingsView(
  setup: BackupSetup,
  offsite: boolean,
): BackupSettingsView {
  return {
    state: setup.state,
    offBy: setup.offBy,
    keyFrom: setup.keyFrom,
    recipient: setup.config.recipients[0] ?? null,
    defaultFolder: setup.defaultFolder,
    offsite,
  };
}

export function createBackupsRouter(deps: BackupRouterDeps) {
  const router = express.Router();
  router.use(express.json({ limit: '4kb' }));
  router.use(validateSessionMiddleware);
  router.use((_req: Request, res: Response, next) => {
    if (!isServerOwner(deps.accountDb(), res.locals.user_id)) {
      res.status(403).json({ status: 'error', reason: 'not-owner' });
      return;
    }
    next();
  });

  const view = () => backupSettingsView(deps.setup(), deps.offsite());

  router.get('/settings', (_req, res) => {
    res.json({ status: 'ok', data: view() });
  });

  router.post('/key', async (req, res) => {
    const recipient: unknown = req.body?.recipient;
    const replace: unknown = req.body?.replace ?? false;
    const setup = deps.setup();
    if (setup.keyFrom === 'env') {
      res.status(409).json({ status: 'error', reason: 'key-from-env' });
      return;
    }
    if (
      typeof recipient !== 'string' ||
      recipient.length > 200 ||
      typeof replace !== 'boolean'
    ) {
      res.status(400).json({ status: 'error', reason: 'invalid-recipient' });
      return;
    }
    // Replacing a key is its own, confirmed step in the app.
    if (setup.keyFrom === 'app' && !replace) {
      res.status(409).json({ status: 'error', reason: 'key-exists' });
      return;
    }
    try {
      // Refuses anything but an age public key, a private key included.
      await checkRecipients([recipient]);
    } catch (error) {
      if (!(error instanceof BackupError)) throw error;
      res.status(400).json({ status: 'error', reason: 'invalid-recipient' });
      return;
    }
    const now = deps.now?.() ?? new Date();
    const { replaced, changed } = saveBackupKey(
      deps.accountDb(),
      recipient,
      now,
    );
    if (changed) {
      // Who and when, never key material (not even the public key).
      (deps.log ?? console.log)(
        replaced
          ? `Backup key changed at ${now.toISOString()} by the server owner (user ${String(res.locals.user_id)}). Backups made before then still need the old key.`
          : `Backup key saved at ${now.toISOString()} by the server owner (user ${String(res.locals.user_id)}).`,
      );
      deps.onChanged();
    }
    res.json({ status: 'ok', data: view() });
  });

  router.post('/enabled', (req, res) => {
    const enabled: unknown = req.body?.enabled;
    if (typeof enabled !== 'boolean') {
      res.status(400).json({ status: 'error', reason: 'invalid-enabled' });
      return;
    }
    if (deps.setup().offBy === 'env') {
      res.status(409).json({ status: 'error', reason: 'off-by-env' });
      return;
    }
    storeBackupSettings(deps.accountDb(), { enabled });
    deps.onChanged();
    res.json({ status: 'ok', data: view() });
  });

  return router;
}
