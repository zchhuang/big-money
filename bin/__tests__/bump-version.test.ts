import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../bump-version.mts', import.meta.url));
const packages = [
  '',
  'packages/api/',
  'packages/cli/',
  'packages/desktop-client/',
  'packages/desktop-electron/',
  'packages/loot-core/',
  'packages/mobile-client/',
  'packages/sync-server/',
];
const xcodeProject =
  'packages/mobile-client/ios/App/App.xcodeproj/project.pbxproj';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'bump-version-'));
  for (const folder of packages) {
    mkdirSync(path.join(root, folder), { recursive: true });
    writeFileSync(
      path.join(root, folder, 'package.json'),
      `{\n  "name": "x",\n  "version": "1.10.0",\n  "dependencies": { "y": "26.11.0" }\n}\n`,
    );
  }
  mkdirSync(path.dirname(path.join(root, xcodeProject)), { recursive: true });
  writeFileSync(
    path.join(root, xcodeProject),
    'MARKETING_VERSION = 1.10.0;\nMARKETING_VERSION = 1.10.0;\n',
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function bump(...args: string[]) {
  return spawnSync(process.execPath, [script, '--root', root, ...args], {
    encoding: 'utf8',
  });
}

function versions() {
  return packages.map(
    folder =>
      JSON.parse(readFileSync(path.join(root, folder, 'package.json'), 'utf8'))
        .version,
  );
}

describe('bump-version', () => {
  it('moves every package and the iPhone app to the next minor version', () => {
    expect(bump().status).toBe(0);
    expect(new Set(versions())).toEqual(new Set(['1.11.0']));
    expect(readFileSync(path.join(root, xcodeProject), 'utf8')).toBe(
      'MARKETING_VERSION = 1.11.0;\nMARKETING_VERSION = 1.11.0;\n',
    );
  });

  it('bumps the patch number, or sets an exact version', () => {
    expect(bump('patch').status).toBe(0);
    expect(versions()[0]).toBe('1.10.1');
    expect(bump('2.0.0').status).toBe(0);
    expect(new Set(versions())).toEqual(new Set(['2.0.0']));
  });

  it('reads the bump whether it comes before or after --root', () => {
    const result = spawnSync(
      process.execPath,
      [script, 'patch', '--root', root],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(versions()[0]).toBe('1.10.1');
  });

  it('leaves dependency versions alone', () => {
    bump();
    expect(readFileSync(path.join(root, 'package.json'), 'utf8')).toContain(
      '"y": "26.11.0"',
    );
  });

  it('refuses an unknown bump and changes nothing', () => {
    const result = bump('major');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Use minor, patch');
    expect(new Set(versions())).toEqual(new Set(['1.10.0']));
  });
});
