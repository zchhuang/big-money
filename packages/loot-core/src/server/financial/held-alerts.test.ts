import * as asyncStorage from '#platform/server/asyncStorage';
import * as db from '#server/db';
import { PostError } from '#server/errors';
import { handlers } from '#server/main';
import { runHandler } from '#server/mutators';
import * as requests from '#server/post';
import { loadPrefs, savePrefs } from '#server/prefs';
import type {
  HeldAlertReport,
  LedgerPlan,
  PlannedTransaction,
} from '#types/models';

import { readHeldAlerts } from './held-alerts';

// A real budget; only the requests to the server are stood in.
const TODAY = '2017-01-01';
let upserts: LedgerPlan['upserts'];
let isDown: boolean;
let isOn: boolean;
let posted: HeldAlertReport[];

function wants(id: string, patch: Partial<PlannedTransaction> = {}) {
  upserts.push({
    canonicalId: id,
    actualTransactionId: null,
    transaction: {
      account: 'checking',
      date: '2016-12-20',
      amount: -1000,
      imported_id: `big-money:${id}`,
      imported_payee: `Fixture ${id}`,
      pending: false,
      ...patch,
    },
  });
}

/** A row here that the bank now has another amount for. */
async function holds(id: string, reconciled: boolean) {
  wants(id, { amount: -1500 });
  return db.insertTransaction({
    account: 'checking',
    date: '2016-12-20',
    amount: -1000,
    imported_id: `big-money:${id}`,
    reconciled,
  });
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadPrefs();
  await savePrefs({ cloudFileId: 'budget-file' });
  await db.insertAccount({ id: 'checking', name: 'Fixture Checking' });
  await db.insertAccount({ id: 'old', name: 'Fixture Old', closed: 1 });
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
  upserts = [];
  isDown = false;
  isOn = true;
  posted = [];
  vi.spyOn(requests, 'getJSON').mockImplementation(async () => ({
    profile: { 'held.attention': { enabled: isOn } },
  }));
  vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
    if (String(url).endsWith('/alerts/held')) {
      posted.push(body as HeldAlertReport);
      return { raised: 0 };
    }
    if (isDown) throw new PostError('network-failure');
    return { upserts, deletions: [], unresolvedAccounts: [] };
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('readHeldAlerts', () => {
  it('tells of what waits for the person, and not of what will sync', async () => {
    await holds('locked', true);
    await holds('free', false);
    expect(await readHeldAlerts(TODAY)).toEqual({
      today: TODAY,
      held: [{ topic: 'locked', accountName: 'Fixture Checking', count: 1 }],
    });
  });

  it('tells of a closed account once, however much its bank sends', async () => {
    wants('a', { account: 'old' });
    wants('b', { account: 'old' });
    expect((await readHeldAlerts(TODAY))?.held).toEqual([
      { topic: 'closed:old', accountName: 'Fixture Old', count: 2 },
    ]);
  });

  it('says nothing while the server cannot be read', async () => {
    await holds('locked', true);
    isDown = true;
    expect(await readHeldAlerts(TODAY)).toBeNull();
  });
});

describe('alerts-held-report', () => {
  const report = () => runHandler(handlers['alerts-held-report']);

  it('reports when something changed, and nothing while it is off', async () => {
    isOn = false;
    expect(await report()).toEqual({ sent: false });
    isOn = true;
    expect(await report()).toEqual({ sent: true });
    expect(await report()).toEqual({ sent: false });
    const row = await holds('locked', true);
    expect(await report()).toEqual({ sent: true });
    await db.updateTransaction({ id: row, reconciled: false });
    expect(await report()).toEqual({ sent: true });
    expect(posted.map(({ held }) => held.length)).toEqual([0, 1, 0]);
  });
});
