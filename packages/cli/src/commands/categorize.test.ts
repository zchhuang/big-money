import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as api from '@actual-app/api';

import { openFeedback, signedInUserId } from './categorize';

vi.mock('@actual-app/api', () => ({
  internal: { send: vi.fn() },
}));

const send = vi.mocked(api.internal!.send);

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'big-money-categorize-'));
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

function signedInAs(userId: string | null) {
  send.mockResolvedValueOnce({ offline: false, userId } as never);
}

// The feedback file is keyed by the person the server confirms (CATEGORIZATION.md).
it('gives each person the server confirms their own feedback for a budget', async () => {
  const config = {
    dataDir,
    serverUrl: 'http://localhost:5006',
    syncId: 'fixture-budget',
  };
  signedInAs('person-a');
  const mine = await openFeedback(config);
  mine.state.entries.push({
    transactionId: 'a-only',
    fingerprint: 'fixture-hash',
    state: 'rejected',
    attempts: 0,
  });
  mine.save();

  signedInAs('person-b');
  expect((await openFeedback(config)).state.entries).toEqual([]);
  signedInAs('person-a');
  expect(
    (await openFeedback(config)).state.entries.map(e => e.transactionId),
  ).toEqual(['a-only']);
  expect(send).toHaveBeenCalledWith('subscribe-get-user');
});

it.each([
  ['signed out', null],
  ['offline', { offline: true }],
  ['without a user ID', { offline: false, userId: null }],
])('refuses when the session is %s', async (_case, user) => {
  send.mockResolvedValueOnce(user as never);
  await expect(signedInUserId()).rejects.toThrow('confirm who is signed in');
});
