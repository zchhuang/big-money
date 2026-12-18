// Sets Big Money's version in every place that carries it, so they never
// drift apart. See docs/big-money/RELEASES.md.
//
//   yarn version:bump          1.10.0 -> 1.11.0 (a release)
//   yarn version:bump patch    1.10.0 -> 1.10.1 (a fix to the last release)
//   yarn version:bump 2.0.0    an exact version
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE_FILES = [
  'package.json',
  'packages/api/package.json',
  'packages/cli/package.json',
  'packages/desktop-client/package.json',
  'packages/desktop-electron/package.json',
  'packages/loot-core/package.json',
  'packages/mobile-client/package.json',
  'packages/sync-server/package.json',
];
const XCODE_PROJECT =
  'packages/mobile-client/ios/App/App.xcodeproj/project.pbxproj';

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const VERSION_LINE = /^(\s*"version":\s*)"[^"]*"/m;

function nextVersion(current: string, bump: string): string {
  if (VERSION.test(bump)) return bump;
  const match = VERSION.exec(current);
  if (!match) throw new Error(`The current version, ${current}, is not x.y.z.`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Use minor, patch or an x.y.z version, not "${bump}".`);
}

function main(args: string[]) {
  const rootIndex = args.indexOf('--root');
  const root =
    rootIndex >= 0
      ? path.resolve(args[rootIndex + 1])
      : path.resolve(fileURLToPath(import.meta.url), '../..');
  const rest =
    rootIndex >= 0
      ? [...args.slice(0, rootIndex), ...args.slice(rootIndex + 2)]
      : args;
  const bump = rest[0] ?? 'minor';

  const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
  const current = String(JSON.parse(read('package.json')).version);
  const version = nextVersion(current, bump);

  for (const file of PACKAGE_FILES) {
    const text = read(file);
    if (!VERSION_LINE.test(text)) throw new Error(`${file} has no version.`);
    writeFileSync(
      path.join(root, file),
      text.replace(VERSION_LINE, `$1"${version}"`),
    );
  }
  writeFileSync(
    path.join(root, XCODE_PROJECT),
    read(XCODE_PROJECT).replace(
      /MARKETING_VERSION = [^;]+;/g,
      `MARKETING_VERSION = ${version};`,
    ),
  );
  console.log(`Big Money ${current} -> ${version}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
