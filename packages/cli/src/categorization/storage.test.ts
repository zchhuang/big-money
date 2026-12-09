import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openReviewState } from './storage';

const server = 'http://localhost:5006';
const budget = 'budget-one';

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'big-money-feedback-'));
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

function open(person: string) {
  return openReviewState(directory, server, budget, person);
}

function rejectOne(person: string, transactionId: string) {
  const state = open(person);
  state.state.entries.push({
    transactionId,
    fingerprint: 'fixture-hash',
    state: 'rejected',
    attempts: 0,
  });
  state.save();
}

// The file the CLI wrote before feedback had a person in its key: the
// on-disk format that existing installs already hold.
function writeUnscopedFile() {
  const scope = createHash('sha256')
    .update(JSON.stringify([new URL(server).href, budget]))
    .digest('hex');
  writeFileSync(
    join(directory, `categorization-${scope}.json`),
    JSON.stringify({
      version: 1,
      scope,
      entries: [
        {
          transactionId: 'from-before',
          fingerprint: 'fixture-hash',
          state: 'rejected',
          attempts: 0,
        },
      ],
      decisions: [],
    }),
  );
  return join(directory, `categorization-${scope}.json`);
}

function scopeOf(person: string) {
  return createHash('sha256')
    .update(JSON.stringify([new URL(server).href, budget, person]))
    .digest('hex');
}

const ids = (person: string) =>
  open(person).state.entries.map(entry => entry.transactionId);

describe('feedback storage per person', () => {
  it('keeps two people on one device and budget apart', () => {
    rejectOne('person-a', 'a-only');
    rejectOne('person-b', 'b-only');

    expect(ids('person-a')).toEqual(['a-only']);
    expect(ids('person-b')).toEqual(['b-only']);
  });

  it('refuses to open feedback without a person', () => {
    expect(() => open('')).toThrow('signed-in person');
  });

  it('gives an unscoped file to the first person who opens it, once', () => {
    const unscoped = writeUnscopedFile();

    const first = open('person-a');
    expect(first.earlierFeedback).toBe('claimed');
    expect(first.state.entries.map(e => e.transactionId)).toEqual([
      'from-before',
    ]);
    expect(existsSync(unscoped)).toBe(false);
    const other = open('person-b');
    expect(other.state.entries).toEqual([]);
    expect(other.earlierFeedback).toBe('claimed-by-another');
    const again = open('person-a');
    expect(again.state.entries.map(e => e.transactionId)).toEqual([
      'from-before',
    ]);
    expect(again.earlierFeedback).toBeUndefined();
  });

  it('says nothing about earlier feedback when there was none', () => {
    expect(open('person-a').earlierFeedback).toBeUndefined();
  });

  it('tidies a claim that stopped after writing the new file', () => {
    rejectOne('person-a', 'a-only');
    const unscoped = writeUnscopedFile();
    renameSync(unscoped, `${unscoped}.claiming-${scopeOf('person-a')}`);

    expect(ids('person-a')).toEqual(['a-only']);
    expect(existsSync(`${unscoped}.claiming-${scopeOf('person-a')}`)).toBe(
      false,
    );
    expect(existsSync(`${unscoped}.claimed-${scopeOf('person-a')}`)).toBe(true);
  });

  it('names the file when saved feedback is unreadable', () => {
    const unscoped = writeUnscopedFile();
    writeFileSync(unscoped, '{"version":2}');
    expect(() => open('person-a')).toThrow(
      /Invalid categorization state.*categorization-/,
    );
  });

  it('finishes a claim that stopped half way for the same person only', () => {
    const unscoped = writeUnscopedFile();
    // The first step of a claim: the file is renamed for its new owner.
    renameSync(unscoped, `${unscoped}.claiming-${scopeOf('person-a')}`);

    expect(ids('person-b')).toEqual([]);
    expect(ids('person-a')).toEqual(['from-before']);
    expect(
      readdirSync(directory).filter(name => name.includes('.claiming-')),
    ).toEqual([]);
  });
});
