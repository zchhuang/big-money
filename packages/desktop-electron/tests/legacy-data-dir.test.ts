import fs from 'fs';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { copyLegacyUserData } from '../legacy-data-dir';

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

    expect(copyLegacyUserData(appData, current)).toBe(true);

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

  it('does nothing on a fresh install', () => {
    expect(copyLegacyUserData(appData, current)).toBe(false);
    expect(fs.existsSync(current)).toBe(false);
  });

  it('does not overwrite a new folder that already exists', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.mkdirSync(current);
    fs.writeFileSync(path.join(current, 'global-store.json'), 'new');

    expect(copyLegacyUserData(appData, current)).toBe(false);
    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('new');
  });

  it('ignores a file, rather than a folder, named Actual', () => {
    fs.writeFileSync(legacy, 'not a folder');

    expect(copyLegacyUserData(appData, current)).toBe(false);
    expect(fs.existsSync(current)).toBe(false);
  });

  it('replaces a copy left half-done by an earlier launch', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), 'old');
    fs.mkdirSync(`${current}.copying`);
    fs.writeFileSync(path.join(`${current}.copying`, 'partial'), 'x');

    expect(copyLegacyUserData(appData, current)).toBe(true);
    expect(fs.existsSync(path.join(current, 'partial'))).toBe(false);
    expect(
      fs.readFileSync(path.join(current, 'global-store.json'), 'utf8'),
    ).toBe('old');
  });
});
