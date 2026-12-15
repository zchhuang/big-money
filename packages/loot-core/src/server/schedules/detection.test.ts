import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { handlers } from '#server/main';
import { app } from '#server/main-app';
import { runHandler } from '#server/mutators';
import { loadPrefs } from '#server/prefs';
import { loadRules } from '#server/transactions/transaction-rules';
import * as months from '#shared/months';
import { q } from '#shared/query';
import { dismissalPrefs } from '#shared/schedule-discovery';
import type { DiscoverScheduleEntity } from '#types/models';

import { DETECTION_DELAY_MS } from './detection';
import * as finder from './find-schedules';

const testGlobal = global as typeof globalThis & {
  emptyDatabase: () => () => Promise<void>;
};

let account: string;
let payee: string;

/** Wraps the real scan, so a test can hold it, count it or make it fail. */
const scan = vi.spyOn(finder, 'findSchedules');

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  scan.mockClear();
  await testGlobal.emptyDatabase()();
  await loadPrefs();
  await loadMappings();
  await loadRules();
  account = await db.insertAccount({ name: 'Card', offbudget: 0, closed: 0 });
  payee = await db.insertPayee({ name: 'Streaming service' });
  app.startServices();
});

afterEach(async () => {
  await app.stopServices();
  vi.useRealTimers();
});

function monthly(count: number, to = payee, amount = -1500) {
  return Array.from({ length: count }, (_, i) => ({
    account,
    payee: to,
    amount,
    date: `2016-${String(12 - i).padStart(2, '0')}-05`,
    imported_payee: 'STREAMING 123',
    imported_id: `${to}-${amount}-${i}`,
  }));
}

function importRows(transactions: ReturnType<typeof monthly>) {
  return runHandler(handlers['transactions-import'], {
    accountId: account,
    transactions,
    isPreview: false,
  });
}

async function settle() {
  await vi.advanceTimersByTimeAsync(DETECTION_DELAY_MS);
  // Lets the scan's own queries and pauses finish.
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(1);
}

function syncFinished() {
  app.events.emit('sync', { type: 'success', tables: [] });
}

async function dismiss(suggestions: DiscoverScheduleEntity[]) {
  for (const [id, value] of Object.entries(dismissalPrefs(suggestions))) {
    await runHandler(handlers['preferences/save'], {
      id: id as keyof ReturnType<typeof dismissalPrefs>,
      value,
    });
  }
}

async function rescan() {
  const result = handlers['schedule/discover']();
  await settle();
  return result;
}

const pending = () => handlers['schedule/suggestions']();

describe('automatic recurring payment detection', () => {
  it('suggests what an import brought in, without creating a schedule', async () => {
    const result = await importRows(monthly(5));
    expect(result.added).toHaveLength(5);
    expect(await pending()).toEqual([]);

    await settle();

    const suggestions = await pending();
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({ account, payee, amount: -1500 });
    expect((await aqlQuery(q('schedules').select('*'))).data).toEqual([]);
  });

  it('scans once a day after a sync, and not for a row typed by hand', async () => {
    syncFinished();
    await settle();
    expect(scan).toHaveBeenCalledTimes(1);

    await db.insertTransaction({
      account,
      payee,
      date: '2016-12-05',
      amount: -1500,
    });
    syncFinished();
    await settle();
    expect(scan).toHaveBeenCalledTimes(1);

    const tomorrow = vi
      .spyOn(months, 'currentDay')
      .mockReturnValue('2017-01-02');
    try {
      syncFinished();
      await settle();
      expect(scan).toHaveBeenCalledTimes(2);
    } finally {
      tomorrow.mockRestore();
    }
  });

  it('runs one scan for several batches, and never two at once', async () => {
    for (const row of monthly(5)) await importRows([row]);
    await settle();
    expect(scan).toHaveBeenCalledTimes(1);

    const first = handlers['schedule/discover']();
    const second = handlers['schedule/discover']();
    await settle();
    expect(await second).toBe(await first);
    expect(scan).toHaveBeenCalledTimes(2);
  });

  it('scans again for rows imported while a scan was running', async () => {
    // Held for longer than the delay before the import asks for its own scan.
    const heldFor = DETECTION_DELAY_MS * 2;
    scan.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, heldFor));
      return [];
    });
    const running = handlers['schedule/discover']();
    await importRows(monthly(5));
    await settle();
    expect(scan).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(heldFor);
    expect(await running).toEqual([]);
    await settle();
    expect(scan).toHaveBeenCalledTimes(2);
    expect(await pending()).toHaveLength(1);
  });

  it('keeps a dismissed suggestion away after more imports and a payee merge', async () => {
    await importRows(monthly(5));
    await settle();
    await dismiss(await pending());
    expect(await pending()).toEqual([]);

    const renamed = await db.insertPayee({ name: 'Streaming service inc' });
    await importRows([{ ...monthly(1, renamed)[0], date: '2017-01-05' }]);
    await runHandler(handlers['payees-merge'], {
      targetId: renamed,
      mergeIds: [payee],
    });

    const found = await rescan();
    expect(found.map(suggestion => suggestion.payee)).toEqual([renamed]);
    expect(await pending()).toEqual([]);
  });

  it('leaves out what a schedule tracks, even with no linked transactions', async () => {
    const other = -9900;
    await importRows([...monthly(5)]);
    await settle();
    const [suggestion] = await pending();
    await runHandler(handlers['schedule/create'], {
      conditions: suggestion._conditions,
      schedule: {},
    });

    expect(await pending()).toEqual([]);
    expect(await rescan()).toEqual([]);

    // The same merchant's other subscription is still worth suggesting.
    await importRows(
      monthly(5, payee, other).map(row => ({
        ...row,
        date: row.date.replace('-05', '-20'),
      })),
    );
    await settle();
    expect((await pending()).map(({ amount }) => amount)).toEqual([other]);
  });

  it('still suggests a payment that only a one-time schedule matches', async () => {
    await runHandler(handlers['schedule/create'], {
      conditions: [
        { op: 'is', field: 'account', value: account },
        { op: 'is', field: 'payee', value: payee },
        { op: 'is', field: 'date', value: '2015-03-01' },
        { op: 'is', field: 'amount', value: -1500 },
      ],
      schedule: {},
    });
    await importRows(monthly(5));
    await settle();
    expect(await pending()).toHaveLength(1);
  });

  it('drops a found suggestion once its payee is merged into a scheduled one', async () => {
    await importRows(monthly(5));
    await settle();
    const [suggestion] = await pending();
    const scheduled = await db.insertPayee({ name: 'Streaming service inc' });
    await runHandler(handlers['schedule/create'], {
      conditions: [
        ...suggestion._conditions.filter(({ field }) => field !== 'payee'),
        { op: 'is', field: 'payee', value: scheduled },
      ],
      schedule: {},
    });
    expect(await pending()).toHaveLength(1);

    await runHandler(handlers['payees-merge'], {
      targetId: scheduled,
      mergeIds: [payee],
    });
    expect(await pending()).toEqual([]);
  });

  it('drops a found suggestion once its account is closed', async () => {
    await importRows(monthly(5));
    await settle();
    expect(await pending()).toHaveLength(1);
    await db.updateAccount({ id: account, closed: 1 });
    expect(await pending()).toEqual([]);
  });

  it('does not fail an import or a sync, and recovers at the next import', async () => {
    const rejections = vi.fn();
    process.on('unhandledRejection', rejections);
    try {
      scan.mockRejectedValueOnce(new Error('scan failed'));
      const result = await importRows(monthly(4));
      syncFinished();
      await settle();
      expect(scan).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({ errors: [] });
      expect(await pending()).toEqual([]);

      await importRows([{ ...monthly(5)[4] }]);
      await settle();
      expect(await pending()).toHaveLength(1);
      expect(rejections).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', rejections);
    }
  });

  it('tries a failing daily scan once, not at every sync', async () => {
    scan.mockRejectedValueOnce(new Error('scan failed'));
    syncFinished();
    await settle();
    syncFinished();
    await settle();
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it('drops a scan whose budget closed before it finished', async () => {
    await importRows(monthly(5));
    const late = handlers['schedule/discover']();
    await app.stopServices();
    app.startServices();
    await settle();
    expect(await late).toHaveLength(1);
    expect(await pending()).toEqual([]);
  });
});
