import { randomBytes, randomUUID } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { createFinancialStore } from '#financial/store';
import {
  registerJob,
  resetServerJobsForTests,
  startServerJobs,
  stopServerJobs,
} from '#jobs/runtime';
import { createVault } from '#plaid/vault';
import { createProfileService } from '#profiles/service';

import {
  deleteUser,
  transferAllFilesFromUser,
  updateFileOwner,
} from './user-service';

afterEach(async () => {
  await stopServerJobs(0);
  resetServerJobsForTests();
});

function createPerson() {
  const userId = `delete-${randomUUID()}`;
  getAccountDb().mutate(
    "INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES (?, ?, ?, 1, 0, 'BASIC')",
    [userId, userId, userId],
  );
  return {
    userId,
    profileId: createProfileService(getAccountDb().db).ensurePersonalProfile(
      userId,
    ),
  };
}

describe('deleting a user', () => {
  it("deletes their personal profile and cancels its jobs, and leaves another person's alone", () => {
    registerJob({
      type: 'test.profile-refresh',
      parsePayload: raw => raw,
      // Scheduled an hour ahead, so it never runs in this test.
      run: async () => {
        throw new Error('not expected to run');
      },
    });
    const jobs = startServerJobs(getAccountDb().db);
    const later = Date.now() + 3_600_000;
    const gone = createPerson();
    const kept = createPerson();
    const [goneJob, keptJob] = [gone, kept].map(
      person =>
        jobs.enqueue('test.profile-refresh', {
          owner: { kind: 'profile', id: person.profileId },
          payload: {},
          runAt: later,
        }).jobId,
    );

    expect(deleteUser(gone.userId)).toBe(1);

    const profile = (id: string) =>
      getAccountDb().first('SELECT id FROM profiles WHERE id = ?', [id]);
    expect(profile(gone.profileId)).toBeNull();
    expect(profile(kept.profileId)).toEqual({ id: kept.profileId });
    expect(
      jobs.getJob(goneJob, { kind: 'profile', id: gone.profileId })?.state,
    ).toBe('cancelled');
    expect(
      jobs.getJob(keptJob, { kind: 'profile', id: kept.profileId })?.state,
    ).toBe('queued');
    deleteUser(kept.userId);
  });
});

const vault = createVault(randomBytes(32));
const currency = { code: 'USD', scale: 2 };

// One person's account, with one transaction, mapped and acknowledged in
// their own budget.
function personWithMappedBudget() {
  const person = createPerson();
  const fileId = `file-${randomUUID()}`;
  getAccountDb().mutate(
    'INSERT INTO files (id, owner, deleted) VALUES (?, ?, 0)',
    [fileId, person.userId],
  );
  const store = createFinancialStore(
    getAccountDb().db,
    vault,
    person.profileId,
  );
  const source = { provider: 'plaid', connectionId: `item-${randomUUID()}` };
  const accountId = store.registerAccount(source, 'account-1', {
    name: 'Checking',
    type: 'bank',
    currency,
  }).id;
  store.ingest(source, [
    {
      externalId: 'purchase-1',
      sourceAccountId: 'account-1',
      accountId,
      version: 1,
      observedAt: '2026-11-12T12:00:00Z',
      date: '2026-11-11',
      amount: { ...currency, minor: '-1299' },
      description: 'Fixture merchant',
      status: 'posted',
      verification: 'verified',
      raw: { source: 'fixture' },
    },
  ]);
  store.mapAccount(accountId, fileId, 'actual-checking', null);
  const [tx] = store.transactions();
  store.acknowledgeLedger(fileId, {
    transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-1' }],
    removals: [],
  });
  return { ...person, fileId, store, accountId, txId: tx.id };
}

function links(fileId: string) {
  return getAccountDb()
    .all(
      `SELECT 'account' AS kind, profile_id FROM financial_account_links WHERE file_id = ?
       UNION ALL
       SELECT 'transaction', profile_id FROM financial_transaction_links WHERE file_id = ?`,
      [fileId, fileId],
    )
    .map(
      (row: { kind: string; profile_id: string }) =>
        `${row.kind}:${row.profile_id}`,
    )
    .sort();
}

type Person = ReturnType<typeof createPerson>;
type Transfer = (
  ada: ReturnType<typeof personWithMappedBudget>,
  bob: Person,
) => void;
const transfers: Array<[string, Transfer]> = [
  ['updateFileOwner', (ada, bob) => updateFileOwner(bob.userId, ada.fileId)],
  [
    'transferAllFilesFromUser',
    (ada, bob) => transferAllFilesFromUser(bob.userId, ada.userId),
  ],
];

describe('changing who owns a budget', () => {
  it.each(transfers)(
    "%s drops the former owner's links, so the new owner can map the same Actual accounts and nothing comes back on return",
    (_name, transfer) => {
      const ada = personWithMappedBudget();
      const bob = createPerson();
      expect(links(ada.fileId)).toEqual([
        `account:${ada.profileId}`,
        `transaction:${ada.profileId}`,
      ]);

      transfer(ada, bob);

      expect(links(ada.fileId)).toEqual([]);
      const bobStore = createFinancialStore(
        getAccountDb().db,
        vault,
        bob.profileId,
      );
      const bobAccount = bobStore.registerAccount(
        { provider: 'plaid', connectionId: `item-${randomUUID()}` },
        'account-1',
        { name: 'Checking', type: 'bank', currency },
      ).id;
      expect(
        bobStore.mapAccount(bobAccount, ada.fileId, 'actual-checking', null)
          .actualAccountId,
      ).toBe('actual-checking');

      updateFileOwner(ada.userId, ada.fileId);
      // Ada's account waits as unmapped; her records are kept.
      expect(
        ada.store.accounts(ada.fileId).map(acct => acct.actualAccountId),
      ).toEqual([null]);
      expect(ada.store.transactions()).toHaveLength(1);
      expect(links(ada.fileId)).toEqual([]);
      deleteUser(ada.userId);
      deleteUser(bob.userId);
    },
  );

  it("changes only the moved budget's links, leaving the new owner's other budgets alone", () => {
    const ada = personWithMappedBudget();
    const bob = personWithMappedBudget();
    // Bob's links in his own budget, and one Ada left in it earlier.
    getAccountDb().mutate(
      "INSERT INTO financial_account_links(file_id,profile_id,account_id,actual_account_id) VALUES (?,?,?,'actual-left')",
      [bob.fileId, ada.profileId, ada.accountId],
    );
    const before = links(bob.fileId);

    updateFileOwner(bob.userId, ada.fileId);

    expect(links(bob.fileId)).toEqual(before);
    expect(links(ada.fileId)).toEqual([]);
    deleteUser(ada.userId);
    deleteUser(bob.userId);
  });

  it('rolls the owner change back when dropping links fails', () => {
    const ada = personWithMappedBudget();
    const bob = createPerson();
    getAccountDb().exec(
      "CREATE TEMP TRIGGER fail_link_drop BEFORE DELETE ON financial_account_links BEGIN SELECT RAISE(ABORT, 'link drop failed'); END",
    );
    try {
      expect(() => updateFileOwner(bob.userId, ada.fileId)).toThrow(
        'link drop failed',
      );
      expect(() => transferAllFilesFromUser(bob.userId, ada.userId)).toThrow(
        'link drop failed',
      );
    } finally {
      getAccountDb().exec('DROP TRIGGER fail_link_drop');
    }
    expect(
      getAccountDb().first('SELECT owner FROM files WHERE id = ?', [
        ada.fileId,
      ]),
    ).toEqual({ owner: ada.userId });
    expect(links(ada.fileId)).toHaveLength(2);
    deleteUser(ada.userId);
    deleteUser(bob.userId);
  });
});
