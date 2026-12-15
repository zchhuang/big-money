import fs from 'fs';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BACKUP_DIR_PREFIX,
  COPIED_MARKER,
  copyLegacyUserData,
  FAILED_MARKER,
  pinUserDataDir,
  userDataDir,
} from '../legacy-data-dir';

describe('pinUserDataDir', () => {
  // Electron names the folder after the app until it is told otherwise.
  function fakeApp(switches: string[] = []) {
    const paths: Record<string, string> = {
      appData: '/data',
      userData: path.join('/data', 'Big Money'),
    };
    return {
      getPath: (name: string) => paths[name],
      setPath: (name: string, value: string) => {
        paths[name] = value;
      },
      commandLine: { hasSwitch: (name: string) => switches.includes(name) },
    };
  }

  it('keeps the folder existing installs have, whatever the app is called', () => {
    const app = fakeApp();
    pinUserDataDir(app);
    expect(app.getPath('userData')).toBe(path.join('/data', 'Know Thy Wealth'));
  });

  it('leaves a folder given on the command line alone', () => {
    const app = fakeApp(['user-data-dir']);
    pinUserDataDir(app);
    expect(app.getPath('userData')).toBe(path.join('/data', 'Big Money'));
  });
});

describe('copyLegacyUserData', () => {
  let appData: string;
  let current: string;
  let legacy: string;

  beforeEach(() => {
    appData = fs.mkdtempSync(path.join(os.tmpdir(), 'big-money-appdata-'));
    current = userDataDir(appData);
    legacy = path.join(appData, 'Actual');
  });

  afterEach(() => {
    fs.rmSync(appData, { recursive: true, force: true });
  });

  it('copies the old Actual folder into the new one and leaves the old one untouched', () => {
    fs.mkdirSync(path.join(legacy, 'server-files'), { recursive: true });
    fs.writeFileSync(
      path.join(legacy, 'global-store.json'),
      '{"theme":"dark"}',
    );
    fs.writeFileSync(path.join(legacy, 'server-files', 'account.sqlite'), 'db');

    expect(copyLegacyUserData(appData, current).status).toBe('copied');

    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('{"theme":"dark"}');
    expect(
      fs.readFileSync(
        path.join(current, 'server-files', 'account.sqlite'),
        'utf8',
      ),
    ).toBe('db');
    // A later write to the new folder must not reach the old one.
    fs.writeFileSync(path.join(current, 'global-store.json'), '{}');
    expect(
      fs.readFileSync(path.join(legacy, 'global-store.json'), 'utf8'),
    ).toBe('{"theme":"dark"}');
    expect(fs.existsSync(`${current}.copying`)).toBe(false);
  });

  it('copies the contents of a symlinked Actual folder, not the link', () => {
    const elsewhere = path.join(appData, 'Dropbox', 'Actual');
    fs.mkdirSync(elsewhere, { recursive: true });
    fs.writeFileSync(path.join(elsewhere, 'global-store.json'), 'old');
    fs.symlinkSync(elsewhere, legacy, 'dir');

    expect(copyLegacyUserData(appData, current).status).toBe('copied');

    expect(fs.lstatSync(current).isSymbolicLink()).toBe(false);
    fs.writeFileSync(path.join(current, 'global-store.json'), 'new');
    expect(
      fs.readFileSync(path.join(elsewhere, 'global-store.json'), 'utf8'),
    ).toBe('old');
  });

  it('skips the Chromium caches at the top of the folder', () => {
    fs.mkdirSync(path.join(legacy, 'Code Cache'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'Code Cache', 'blob'), 'x');
    fs.mkdirSync(path.join(legacy, 'server-files', 'Cache'), {
      recursive: true,
    });
    fs.writeFileSync(path.join(legacy, 'server-files', 'Cache', 'keep'), 'y');

    expect(copyLegacyUserData(appData, current).status).toBe('copied');

    expect(fs.existsSync(path.join(current, 'Code Cache'))).toBe(false);
    expect(
      fs.readFileSync(
        path.join(current, 'server-files', 'Cache', 'keep'),
        'utf8',
      ),
    ).toBe('y');
  });

  it('does nothing on a fresh install', () => {
    expect(copyLegacyUserData(appData, current).status).toBe('skipped');
    expect(fs.existsSync(current)).toBe(false);
  });

  it('copies into a new folder that exists but holds no settings yet', () => {
    // Electron can create the folder (crash reports, caches) before this runs.
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.mkdirSync(path.join(current, 'Crashpad'), { recursive: true });

    expect(copyLegacyUserData(appData, current).status).toBe('copied');

    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('old');
    expect(fs.existsSync(path.join(current, 'Crashpad'))).toBe(true);
    expect(fs.existsSync(path.join(current, COPIED_MARKER))).toBe(true);
  });

  it('does not copy again once a copy has finished', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'server.txt'), 'old');
    expect(copyLegacyUserData(appData, current).status).toBe('copied');
    fs.writeFileSync(path.join(current, 'server.txt'), 'changed here');

    expect(copyLegacyUserData(appData, current).status).toBe('skipped');
    expect(fs.readFileSync(path.join(current, 'server.txt'), 'utf8')).toBe(
      'changed here',
    );
  });

  it('reports a failed copy and retries it on the next launch', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    // An unreadable file makes the copy fail.
    const locked = path.join(legacy, 'locked.sqlite');
    fs.writeFileSync(locked, 'db');
    fs.chmodSync(locked, 0o000);
    let first;
    try {
      first = copyLegacyUserData(appData, current);
    } finally {
      fs.chmodSync(locked, 0o600);
    }
    expect(first.status).toBe('failed');
    expect(fs.existsSync(`${current}.copying`)).toBe(false);

    // Meanwhile the app started and wrote settings of its own.
    fs.writeFileSync(path.join(current, 'global-store.json'), 'written since');

    expect(copyLegacyUserData(appData, current).status).toBe('copied');
    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('old');
    expect(fs.existsSync(path.join(current, FAILED_MARKER))).toBe(false);
    // What the old files replaced is kept, not lost.
    const backups = fs
      .readdirSync(current)
      .filter(name => name.startsWith(BACKUP_DIR_PREFIX));
    expect(backups).toHaveLength(1);
    expect(
      fs.readFileSync(
        path.join(current, backups[0], 'global-store.json'),
        'utf8',
      ),
    ).toBe('written since');
  });

  it('clears a stale unfinished backup even once the copy is finished', () => {
    fs.mkdirSync(legacy);
    fs.mkdirSync(current);
    fs.writeFileSync(path.join(current, COPIED_MARKER), '');
    const stale = path.join(
      current,
      `${BACKUP_DIR_PREFIX}${Date.now() - 2 * 60 * 60 * 1000}.partial`,
    );
    fs.mkdirSync(stale);

    expect(copyLegacyUserData(appData, current).status).toBe('skipped');
    expect(fs.existsSync(stale)).toBe(false);
  });

  it('backs up a same-size file that differs only after the first megabyte', () => {
    const size = 1024 * 1024 + 10;
    const old = Buffer.alloc(size, 1);
    const mine = Buffer.alloc(size, 1);
    mine[size - 1] = 2;
    fs.mkdirSync(path.join(legacy, 'server-files'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'server-files', 'account.sqlite'), old);
    fs.mkdirSync(path.join(current, 'server-files'), { recursive: true });
    fs.writeFileSync(path.join(current, FAILED_MARKER), '');
    fs.writeFileSync(
      path.join(current, 'server-files', 'account.sqlite'),
      mine,
    );

    expect(copyLegacyUserData(appData, current).status).toBe('copied');

    const backups = fs
      .readdirSync(current)
      .filter(name => name.startsWith(BACKUP_DIR_PREFIX));
    expect(backups).toHaveLength(1);
    expect(
      fs
        .readFileSync(
          path.join(current, backups[0], 'server-files', 'account.sqlite'),
        )
        .equals(mine),
    ).toBe(true);
  });

  // The blocked folder sorts after the settings file in one case and before
  // it in the other. Which one the copy reaches first depends on the file
  // system's listing order, so a failed merge may or may not have already
  // replaced the settings file.
  it.each(['server-files', 'a-blocked-folder'])(
    'adds no backup when nothing changed since the last failed attempt (%s in the way)',
    blocked => {
      fs.mkdirSync(path.join(legacy, blocked), { recursive: true });
      fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
      fs.writeFileSync(path.join(legacy, blocked, 'account.sqlite'), 'db');
      fs.mkdirSync(current);
      fs.writeFileSync(path.join(current, FAILED_MARKER), '');
      fs.writeFileSync(path.join(current, 'global-store.json'), 'mine');
      // A file where the old folder has a directory: every merge fails.
      fs.writeFileSync(path.join(current, blocked), 'in the way');

      for (let launch = 0; launch < 3; launch++) {
        expect(copyLegacyUserData(appData, current).status).toBe('failed');
      }

      const backups = fs
        .readdirSync(current)
        .filter(name => name.startsWith(BACKUP_DIR_PREFIX));
      expect(backups).toHaveLength(1);
      expect(
        fs.readFileSync(
          path.join(current, backups[0], 'global-store.json'),
          'utf8',
        ),
      ).toBe('mine');
    },
  );

  it('backs up data the app wrote between two merge attempts', () => {
    fs.mkdirSync(path.join(legacy, 'server-files'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.writeFileSync(path.join(legacy, 'server-files', 'account.sqlite'), 'db');
    fs.mkdirSync(current);
    fs.writeFileSync(path.join(current, FAILED_MARKER), '');
    fs.writeFileSync(path.join(current, 'global-store.json'), 'mine1');
    fs.writeFileSync(path.join(current, 'server-files'), 'in the way');
    expect(copyLegacyUserData(appData, current).status).toBe('failed');

    // The app runs again and saves new settings; then the clash goes away.
    fs.writeFileSync(path.join(current, 'global-store.json'), 'mine2');
    fs.rmSync(path.join(current, 'server-files'));
    expect(copyLegacyUserData(appData, current).status).toBe('copied');

    const backedUp = fs
      .readdirSync(current)
      .filter(name => name.startsWith(BACKUP_DIR_PREFIX))
      .map(name =>
        fs.readFileSync(path.join(current, name, 'global-store.json'), 'utf8'),
      )
      .sort();
    expect(backedUp).toEqual(['mine1', 'mine2']);
  });

  it('is not stopped from backing up by a backup a crash left half-made', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.mkdirSync(current);
    fs.writeFileSync(path.join(current, FAILED_MARKER), '');
    fs.writeFileSync(path.join(current, 'global-store.json'), 'mine');
    // Names carry the time a backup started.
    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
    const crashed = path.join(
      current,
      `${BACKUP_DIR_PREFIX}${twoHoursAgo}.partial`,
    );
    fs.mkdirSync(crashed);
    // Another launch's backup, started a minute ago and still being written.
    const running = path.join(
      current,
      `${BACKUP_DIR_PREFIX}${Date.now() - 60 * 1000}.partial`,
    );
    fs.mkdirSync(running);
    fs.mkdirSync(path.join(current, `${BACKUP_DIR_PREFIX}456`));

    expect(copyLegacyUserData(appData, current).status).toBe('copied');

    const holdsMine = fs
      .readdirSync(current)
      .filter(name => name.startsWith(BACKUP_DIR_PREFIX))
      .filter(name =>
        fs.existsSync(path.join(current, name, 'global-store.json')),
      )
      .map(name =>
        fs.readFileSync(path.join(current, name, 'global-store.json'), 'utf8'),
      );
    expect(holdsMine).toEqual(['mine']);
    // The crashed attempt's unfinished backup is cleared away; a recent one,
    // which another launch may still be writing, is left alone.
    expect({
      crashed: fs.existsSync(crashed),
      running: fs.existsSync(running),
    }).toEqual({ crashed: false, running: true });
  });

  it('retries a merge that a crash cut short', () => {
    fs.mkdirSync(path.join(legacy, 'server-files'), { recursive: true });
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.writeFileSync(path.join(legacy, 'server-files', 'account.sqlite'), 'db');
    // A folder Electron created early, so the copy merges into it.
    fs.mkdirSync(path.join(current, 'Crashpad'), { recursive: true });

    // The process dies during the merge, after global-store.json landed:
    // nothing after that point (the catch block included) gets to write.
    const realCpSync = fs.cpSync;
    const realWriteFileSync = fs.writeFileSync;
    const crash = new Error('process died');
    const cpSpy = vi
      .spyOn(fs, 'cpSync')
      .mockImplementation((source, destination, options) => {
        if (destination !== current) {
          return realCpSync(source, destination, options);
        }
        realCpSync(
          path.join(String(source), 'global-store.json'),
          path.join(current, 'global-store.json'),
        );
        writeSpy.mockImplementation(() => {
          throw crash;
        });
        throw crash;
      });
    const writeSpy = vi.spyOn(fs, 'writeFileSync');
    try {
      copyLegacyUserData(appData, current);
    } finally {
      cpSpy.mockRestore();
      writeSpy.mockRestore();
    }
    expect(fs.writeFileSync).toBe(realWriteFileSync);
    expect(fs.existsSync(path.join(current, 'server-files'))).toBe(false);

    expect(copyLegacyUserData(appData, current).status).toBe('copied');
    expect(
      fs.readFileSync(
        path.join(current, 'server-files', 'account.sqlite'),
        'utf8',
      ),
    ).toBe('db');
  });

  it('does not overwrite a new folder that already holds settings', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.mkdirSync(current);
    fs.writeFileSync(path.join(current, 'global-store.json'), 'new');

    expect(copyLegacyUserData(appData, current).status).toBe('skipped');
    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('new');
  });

  it('ignores a file, rather than a folder, named Actual', () => {
    fs.writeFileSync(legacy, 'not a folder');

    expect(copyLegacyUserData(appData, current).status).toBe('skipped');
    expect(fs.existsSync(current)).toBe(false);
  });

  it('replaces a copy left half-done by an earlier launch', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.mkdirSync(`${current}.copying`);
    fs.writeFileSync(path.join(`${current}.copying`, 'partial'), 'x');

    expect(copyLegacyUserData(appData, current).status).toBe('copied');
    expect(fs.existsSync(path.join(current, 'partial'))).toBe(false);
    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('old');
  });
});
