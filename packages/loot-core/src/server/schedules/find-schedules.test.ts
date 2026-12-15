import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';

import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { loadRules } from '#server/transactions/transaction-rules';
import * as months from '#shared/months';
import { subDays } from '#shared/months';

import { findSchedules } from './find-schedules';

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await loadRules();
});

describe('schedule discovery against the budget ledger', () => {
  it('discovers annual and quarterly activity while excluding transfers and keeping accounts separate', async () => {
    const card = await db.insertAccount({
      name: 'Card',
      offbudget: 0,
      closed: 0,
    });
    const bank = await db.insertAccount({
      name: 'Bank',
      offbudget: 0,
      closed: 0,
    });
    const annual = await db.insertPayee({ name: 'Annual service' });
    const quarterly = await db.insertPayee({ name: 'Quarterly bill' });
    const transfer = await db.insertPayee({
      name: 'Transfer',
      transfer_acct: bank,
    });
    await loadMappings();
    for (const account of [card, bank]) {
      for (const date of ['2025-01-01', '2026-01-01']) {
        await db.insertTransaction({
          account,
          date,
          payee: annual,
          amount: -9900,
        });
      }
    }
    for (const date of ['2025-07-01', '2025-10-01', '2026-01-01']) {
      await db.insertTransaction({
        account: card,
        date,
        payee: quarterly,
        amount: -5000,
      });
      await db.insertTransaction({
        account: card,
        date,
        payee: transfer,
        amount: -8000,
      });
    }
    const schedules = await findSchedules();
    expect(schedules.filter(s => s.payee === annual)).toHaveLength(2);
    expect(schedules.find(s => s.payee === quarterly)?.date).toMatchObject({
      frequency: 'monthly',
      interval: 3,
    });
    expect(schedules.some(s => s.payee === transfer)).toBe(false);
    expect(schedules.every(s => (s.evidence?.transactionCount ?? 0) >= 2)).toBe(
      true,
    );
  });
  it('keeps monthly activity monthly after more than six months of history', async () => {
    const account = await db.insertAccount({
      name: 'Card',
      offbudget: 0,
      closed: 0,
    });
    const payee = await db.insertPayee({ name: 'Monthly service' });
    await loadMappings();
    for (const month of ['01', '02', '03', '04', '05', '06', '07']) {
      await db.insertTransaction({
        account,
        payee,
        date: `2026-${month}-01`,
        amount: -9900,
      });
    }
    const suggestions = await findSchedules();
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].date.frequency).toBe('monthly');
    expect(suggestions[0].date.interval ?? 1).toBe(1);
  });
  it.each([false, true])(
    'prefers current monthly billing over historical quarterly billing (shifted: %s)',
    async shifted => {
      const account = await db.insertAccount({
        name: 'Card',
        offbudget: 0,
        closed: 0,
      });
      const payee = await db.insertPayee({ name: 'Changed cadence' });
      await loadMappings();
      for (const month of ['01', '04', '07', '08', '09', '10', '11']) {
        await db.insertTransaction({
          account,
          payee,
          date: `2026-${month}-${shifted && ['09', '11'].includes(month) ? '02' : '01'}`,
          amount: -9900,
        });
      }
      const suggestions = await findSchedules();
      expect(suggestions).toHaveLength(1);
      expect(suggestions[0].date.frequency).toBe('monthly');
      expect(suggestions[0].date.interval ?? 1).toBe(1);
      expect(suggestions[0].evidence?.lastDate).toBe(
        shifted ? '2026-11-02' : '2026-11-01',
      );
    },
  );
  // Two weekdays each, so at least one is not the day this test runs on.
  it.each([
    ['1st and 3rd Tuesday', 'TU', [1, 3], '2025-06-03'],
    ['1st and 3rd Friday', 'FR', [1, 3], '2025-01-03'],
    ['2nd and 4th Tuesday', 'TU', [2, 4], '2026-11-10'],
    ['2nd and 4th Friday', 'FR', [2, 4], '2025-01-10'],
  ] as const)(
    'finds a payment made every %s, whatever day it is today',
    async (_name, type, weeks, latest) => {
      const account = await db.insertAccount({
        name: 'Bank',
        offbudget: 0,
        closed: 0,
      });
      const payee = await db.insertPayee({ name: 'Twice a month' });
      await loadMappings();
      // Three months of it. The nth weekday of a month falls in its nth seven
      // days.
      for (let weeksAgo = 0; weeksAgo < 13; weeksAgo++) {
        const date = subDays(latest, weeksAgo * 7);
        const nth = Math.ceil(Number(date.slice(8)) / 7);
        if (nth === weeks[0] || nth === weeks[1]) {
          await db.insertTransaction({ account, payee, date, amount: -4200 });
        }
      }
      const [suggestion] = await findSchedules();
      expect(suggestion.date).toMatchObject({
        frequency: 'monthly',
        patterns: weeks.map(value => ({ type, value })),
      });
    },
  );

  describe('series that stopped', () => {
    let today: MockInstance<typeof months.currentDay>;
    beforeEach(() => {
      today = vi.spyOn(months, 'currentDay').mockReturnValue('2026-12-15');
    });
    afterEach(() => today.mockRestore());

    async function suggestAfter(dates: string[], latest: string) {
      const account = await db.insertAccount({
        name: 'Card',
        offbudget: 0,
        closed: 0,
      });
      const payee = await db.insertPayee({ name: 'Service' });
      const shop = await db.insertPayee({ name: 'Shop' });
      await loadMappings();
      for (const date of dates) {
        await db.insertTransaction({ account, payee, date, amount: -1500 });
      }
      await db.insertTransaction({
        account,
        payee: shop,
        date: latest,
        amount: -700,
      });
      return findSchedules();
    }
    const monthly = ['2024-01-05', '2024-02-05', '2024-03-05', '2024-04-05'];
    const weekly = Array.from({ length: 12 }, (_, i) =>
      subDays('2024-04-05', i * 7),
    );
    const yearly = ['2023-03-01', '2024-03-01'];

    // Expected on April 12; a period of 7 days allows 5 days late. Weekly
    // charges also fit a monthly rhythm, which must not bring them back.
    // Expected on May 5; a period of 31 days allows 17 days late.
    it.each([
      ['weekly', weekly, '2024-04-17', 1],
      ['weekly', weekly, '2024-04-18', 0],
      ['weekly', weekly, '2024-04-25', 0],
      ['weekly', weekly, '2024-05-10', 0],
      ['monthly', monthly, '2024-05-22', 1],
      ['monthly', monthly, '2024-05-23', 0],
      // Expected on March 1; a period of 365 days allows 184 days late.
      ['yearly', yearly, '2025-09-01', 1],
      ['yearly', yearly, '2025-09-02', 0],
    ])(
      'judges a %s charge by half its period: %j, latest %s, suggested %i',
      async (_name, dates, latest, count) => {
        expect(await suggestAfter(dates, latest)).toHaveLength(count);
      },
    );

    it('ignores a row entered ahead of time', async () => {
      today.mockReturnValue('2024-04-20');
      const quarterly = ['2023-10-05', '2024-01-05', '2024-04-05'];
      expect(await suggestAfter(quarterly, '2024-10-20')).toHaveLength(1);
    });

    it('does not hide another amount at the same merchant', async () => {
      const account = await db.insertAccount({
        name: 'Card',
        offbudget: 0,
        closed: 0,
      });
      const payee = await db.insertPayee({ name: 'Service' });
      await loadMappings();
      for (const date of weekly) {
        await db.insertTransaction({ account, payee, date, amount: -3000 });
      }
      // The monthly charge is due on the 1st; the weekly one ended April 5.
      for (const date of ['2024-02-01', '2024-03-01', '2024-04-01']) {
        await db.insertTransaction({ account, payee, date, amount: -1499 });
      }
      const shop = await db.insertPayee({ name: 'Shop' });
      await loadMappings();
      await db.insertTransaction({
        account,
        payee: shop,
        date: '2024-04-25',
        amount: -700,
      });
      expect((await findSchedules()).map(({ amount }) => amount)).toEqual([
        -1499,
      ]);
    });

    it('is not brought back by later purchases on other days', async () => {
      const dates = [
        '2022-03-01',
        '2023-03-01',
        '2024-08-20',
        '2024-08-29',
        '2024-09-25',
      ];
      expect(await suggestAfter(dates, '2024-10-01')).toEqual([]);
    });

    it('keeps them when the account itself has no newer transactions', async () => {
      // Every date here is years before today.
      expect(await suggestAfter(monthly, '2024-04-06')).toHaveLength(1);
    });
  });
});
