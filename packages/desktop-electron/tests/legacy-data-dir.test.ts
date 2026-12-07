import fs from 'fs';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  COPIED_MARKER,
  copyLegacyUserData,
  FAILED_MARKER,
} from '../legacy-data-dir';

describe('copyLegacyUserData', () => {
  let appData: string;
  let current: string;
  let legacy: string;

  beforeEach(() => {
    appData = fs.mkdtempSync(path.join(os.tmpdir(), 'ktw-appdata-'));
    current = path.join(appData, 'Know Thy Wealth');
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

    // Meanwhile the app started and wrote default settings.
    fs.writeFileSync(path.join(current, 'global-store.json'), 'defaults');

    expect(copyLegacyUserData(appData, current).status).toBe('copied');
    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('old');
    expect(fs.existsSync(path.join(current, FAILED_MARKER))).toBe(false);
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
