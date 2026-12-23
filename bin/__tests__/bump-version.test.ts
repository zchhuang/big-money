import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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

const notesFolder = 'upcoming-release-notes';

let root: string;

function note(name: string, category: string, text: string) {
  writeFileSync(
    path.join(root, notesFolder, `${name}.md`),
    `---\ncategory: ${category}\nauthors: [zchhuang]\n---\n\n${text}\n`,
  );
}

function changelog() {
  return readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
}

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
  mkdirSync(path.join(root, notesFolder));
  writeFileSync(path.join(root, notesFolder, 'README.md'), 'How to write one.');
  note('add-watchlist', 'Features', 'Keep a watchlist of stocks.');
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

  it('bumps the patch or major number, or sets an exact version', () => {
    expect(bump('patch').status).toBe(0);
    expect(versions()[0]).toBe('1.10.1');
    note('fix', 'Bugfix', 'Fix a thing.');
    expect(bump('major').status).toBe(0);
    expect(new Set(versions())).toEqual(new Set(['2.0.0']));
    note('fix-again', 'Bugfix', 'Fix it again.');
    expect(bump('2.3.0').status).toBe(0);
    expect(versions()[0]).toBe('2.3.0');
  });

  it('moves the release notes into CHANGELOG.md under the new version', () => {
    note('fix-chart', 'Bugfix', 'Fix the chart.');
    note('tidy', 'Maintenance', 'Tidy the build.');
    expect(bump().status).toBe(0);
    const first = changelog();
    expect(first).toMatch(/^# Changelog\n/);
    expect(first).toMatch(
      /## 1\.11\.0 \(\d{4}-\d{2}-\d{2}\)\n\n### Features\n\n- Keep a watchlist of stocks\.\n\n### Bugfixes\n\n- Fix the chart\.\n\n### Maintenance\n\n- Tidy the build\.\n/,
    );
    // The notes are used up; the folder's README stays.
    expect(readdirSync(path.join(root, notesFolder))).toEqual(['README.md']);

    note('faster', 'Enhancements', 'Load faster.');
    expect(bump().status).toBe(0);
    const second = changelog();
    expect(second.indexOf('## 1.12.0')).toBeLessThan(
      second.indexOf('## 1.11.0'),
    );
    expect(second).toContain('- Load faster.');
    expect(second.match(/^# Changelog/gm)).toHaveLength(1);
  });

  it('refuses a release with no notes, or a note it cannot read, and changes nothing', () => {
    rmSync(path.join(root, notesFolder, 'add-watchlist.md'));
    let result = bump();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('nothing to release');

    note('odd', 'Surprises', 'Something.');
    result = bump();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('odd.md needs a category');
    expect(new Set(versions())).toEqual(new Set(['1.10.0']));
    expect(existsSync(path.join(root, 'CHANGELOG.md'))).toBe(false);
    expect(existsSync(path.join(root, notesFolder, 'odd.md'))).toBe(true);
  });

  it('refuses an exact version that is not newer', () => {
    for (const version of ['1.10.0', '1.9.5', '0.20.0']) {
      const result = bump(version);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('is not newer');
    }
    expect(new Set(versions())).toEqual(new Set(['1.10.0']));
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
    const result = bump('huge');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Use major, minor, patch');
    expect(new Set(versions())).toEqual(new Set(['1.10.0']));
  });
});
