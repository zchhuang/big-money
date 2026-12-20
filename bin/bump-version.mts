// Cuts a release: sets Big Money's version in every place that carries it, so
// they never drift apart, and moves the release notes waiting in
// upcoming-release-notes/ into CHANGELOG.md under that version. See
// docs/big-money/RELEASES.md.
//
//   yarn version:bump          1.10.0 -> 1.11.0 (a release)
//   yarn version:bump patch    1.10.0 -> 1.10.1 (a fix to the last release)
//   yarn version:bump major    1.10.0 -> 2.0.0  (a big change)
//   yarn version:bump 2.0.0    an exact version
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

const NOTES_FOLDER = 'upcoming-release-notes';
const CHANGELOG = 'CHANGELOG.md';
const CHANGELOG_TITLE = '# Changelog';
const CHANGELOG_HEADER = `${CHANGELOG_TITLE}

Big Money's releases, newest first. \`yarn version:bump\` writes each entry from
the notes in \`${NOTES_FOLDER}/\`; see docs/big-money/RELEASES.md.
`;
const REPOSITORY_URL = 'https://github.com/zchhuang/big-money';
const CATEGORIES = ['Features', 'Enhancements', 'Bugfixes', 'Maintenance'];
const CATEGORY_SPELLINGS: Record<string, string> = {
  Feature: 'Features',
  Enhancement: 'Enhancements',
  Bugfix: 'Bugfixes',
};

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const VERSION_LINE = /^(\s*"version":\s*)"[^"]*"/m;

function parts(version: string) {
  const match = VERSION.exec(version);
  if (!match) throw new Error(`The version ${version} is not x.y.z.`);
  return match.slice(1).map(Number);
}

function nextVersion(current: string, bump: string): string {
  const now = parts(current);
  const [major, minor, patch] = now;
  if (VERSION.test(bump)) {
    const next = parts(bump);
    const differs = next.findIndex((part, i) => part !== now[i]);
    if (differs < 0 || next[differs] < now[differs]) {
      throw new Error(`${bump} is not newer than ${current}.`);
    }
    return bump;
  }
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(
    `Use major, minor, patch or an x.y.z version, not "${bump}".`,
  );
}

type Note = { file: string; category: string; text: string };

/** One note: front matter with a category, then a single line for people. */
function parseNote(file: string, content: string): Note {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(
    content.replaceAll('\r\n', '\n'),
  );
  const written = match && /^category:\s*(.+?)\s*$/m.exec(match[1])?.[1];
  const category = written && (CATEGORY_SPELLINGS[written] ?? written);
  const text = match?.[2].trim();
  if (!category || !CATEGORIES.includes(category) || !text) {
    throw new Error(
      `${NOTES_FOLDER}/${file} needs a category (${CATEGORIES.join(', ')}) and one line of text.`,
    );
  }
  return { file, category, text: text.replaceAll(/\s*\n\s*/g, ' ') };
}

/** The pull request that added a note, from GitHub's "(#123)" merge subject. */
function pullRequestOf(root: string, file: string) {
  const named = /(?:^|\/)(\d+)\.md$/.exec(file)?.[1];
  if (named) return named;
  try {
    const subject = execFileSync(
      'git',
      ['-C', root, 'log', '-1', '--diff-filter=A', '--format=%s', '--', file],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return /\(#(\d+)\)\s*$/.exec(subject.trim())?.[1] ?? null;
  } catch {
    return null;
  }
}

function changelogEntry(root: string, version: string, notes: Note[]) {
  const date = new Date().toLocaleDateString('en-CA');
  const sections = CATEGORIES.flatMap(category => {
    const lines = notes
      .filter(note => note.category === category)
      .map(note => {
        const pr = pullRequestOf(root, `${NOTES_FOLDER}/${note.file}`);
        const link = pr ? ` ([#${pr}](${REPOSITORY_URL}/pull/${pr}))` : '';
        return `- ${note.text}${link}`;
      });
    return lines.length ? [`### ${category}\n\n${lines.join('\n')}`] : [];
  });
  return `## ${version} (${date})\n\n${sections.join('\n\n')}\n`;
}

/** CHANGELOG.md with the new entry first, below the header. */
function withEntry(changelog: string | null, entry: string) {
  if (changelog === null) return `${CHANGELOG_HEADER}\n${entry}`;
  const firstEntry = changelog.search(/^## /m);
  if (firstEntry < 0) return `${changelog.trimEnd()}\n\n${entry}`;
  return `${changelog.slice(0, firstEntry)}${entry}\n${changelog.slice(firstEntry)}`;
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

  // Everything is read and checked before anything is written.
  const noteFiles = readdirSync(path.join(root, NOTES_FOLDER))
    .filter(file => file.endsWith('.md') && file !== 'README.md')
    .sort();
  if (noteFiles.length === 0) {
    throw new Error(
      `${NOTES_FOLDER}/ has no release notes, so there is nothing to release.`,
    );
  }
  const notes = noteFiles.map(file =>
    parseNote(file, read(path.join(NOTES_FOLDER, file))),
  );
  let changelog: string | null = null;
  try {
    changelog = read(CHANGELOG);
  } catch {
    // The first release makes it.
  }
  if (changelog?.includes(`\n## ${version} `)) {
    throw new Error(`${CHANGELOG} already has ${version}.`);
  }
  const entry = changelogEntry(root, version, notes);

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
  writeFileSync(path.join(root, CHANGELOG), withEntry(changelog, entry));
  for (const file of noteFiles) {
    rmSync(path.join(root, NOTES_FOLDER, file));
  }
  console.log(
    `Big Money ${current} -> ${version}, with ${notes.length} release notes in ${CHANGELOG}.`,
  );
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
