import fs from 'fs';
import os from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resolveUserDataDir } from '../legacy-data-dir';

describe('resolveUserDataDir', () => {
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

  it('keeps using the old Actual folder when only it exists', () => {
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, 'global-store.json'), '{}');

    expect(resolveUserDataDir(appData, current)).toBe(legacy);
  });

  it('uses the new folder on a fresh install', () => {
    expect(resolveUserDataDir(appData, current)).toBe(current);
  });

  it('prefers the new folder once it exists, even if the old one remains', () => {
    fs.mkdirSync(legacy);
    fs.mkdirSync(current);

    expect(resolveUserDataDir(appData, current)).toBe(current);
  });
});
