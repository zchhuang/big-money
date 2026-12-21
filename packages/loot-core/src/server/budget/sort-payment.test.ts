import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { app as schedulesApp } from '#server/schedules/app';
import { loadRules } from '#server/transactions/transaction-rules';
import { undo } from '#server/undo';
import {
  DISMISSED_SPENDING_PREF,
  OUTSIDE_MONTH_GROUPS_PREF,
  parseDismissedSpending,
  parseOutsideMonthGroups,
  parseSortedSpending,
  SORTED_SPENDING_PREF,
} from '#shared/outside-month';
import { q } from '#shared/query';
import type { NewPaymentAnswer } from '#shared/suggested-budget/models';

import { app } from './app';

let car: string;
let tires: string;
let shop: string;

const answer = (given: NewPaymentAnswer, category = car) =>
  app.handlers['budget/sort-payment']({
    transactionId: tires,
    category,
    answer: given,
  });

async function pref(id: string) {
  return (
    await db.first<{ value: string }>(
      'SELECT value FROM preferences WHERE id = ?',
      [id],
    )
  )?.value;
}

async function sorted() {
  return parseSortedSpending(await pref(SORTED_SPENDING_PREF));
}

/** Where the payment is: its category's name and group. */
async function place() {
  return db.first<{ name: string; groupId: string; groupName: string }>(
    `SELECT c.name, g.id AS groupId, g.name AS groupName
       FROM transactions t
       JOIN categories c ON c.id = t.category
       JOIN category_groups g ON g.id = c.cat_group
      WHERE t.id = ?`,
    [tires],
  );
}

async function schedules() {
  const { data } = await aqlQuery(
    q('schedules').select(['name', '_payee', '_amount', '_date', '_actions']),
  );
  return data;
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await loadRules();
  schedulesApp.startServices();
  const living = await db.insertCategoryGroup({ name: 'Living' });
  car = await db.insertCategory({ name: 'Car', cat_group: living });
  const checking = await db.insertAccount({ id: 'checking', name: 'Checking' });
  shop = await db.insertPayee({ name: 'Sample Tires' });
  tires = await db.insertTransaction({
    account: checking,
    date: '2016-12-20',
    amount: -90_000,
    payee: shop,
    category: car,
  });
});

afterEach(() => schedulesApp.stopServices());

describe('budget/sort-payment', () => {
  it.each([
    ['oneOff', 'One-offs'],
    ['moved', 'Moved to investments'],
  ] as const)(
    'moves a %s outside the month, and Undo takes it back',
    async (given, name) => {
      expect(await answer(given)).toBeNull();

      const moved = await place();
      expect(moved).toMatchObject({ name, groupName: 'Outside the month' });
      expect([
        ...parseOutsideMonthGroups(await pref(OUTSIDE_MONTH_GROUPS_PREF)),
      ]).toEqual([moved!.groupId]);
      // Its category says it; nothing else has to.
      expect(await sorted()).toEqual({});

      await undo();
      expect(await place()).toMatchObject({ name: 'Car' });
      expect(await pref(OUTSIDE_MONTH_GROUPS_PREF)).toBe('[]');
      expect(
        await db.all(
          "SELECT id FROM category_groups WHERE name = 'Outside the month' AND tombstone = 0",
        ),
      ).toEqual([]);
    },
  );

  it('uses the group setup made', async () => {
    const made = await app.handlers['budget/setup']({
      month: '2017-01',
      amounts: [],
      choices: [],
      yearly: [],
      moveExisting: false,
    });
    await answer('oneOff');
    expect((await place())?.groupId).toBe('groupId' in made && made.groupId);
  });

  it('remembers usual, moves nothing, and Undo forgets it', async () => {
    await answer('usual');
    expect(await sorted()).toEqual({ [tires]: 'usual' });
    expect(await place()).toMatchObject({ name: 'Car' });

    await undo();
    expect(await sorted()).toEqual({});
  });

  it('makes a yearly schedule a year on, and Undo takes both back', async () => {
    await answer('yearly');
    expect(await schedules()).toEqual([
      expect.objectContaining({
        name: 'Sample Tires (yearly)',
        _payee: shop,
        _amount: -90_000,
        _date: expect.objectContaining({
          frequency: 'yearly',
          start: '2017-12-20',
        }),
        _actions: expect.arrayContaining([
          { op: 'set', field: 'category', value: car },
        ]),
      }),
    ]);
    expect(await sorted()).toEqual({ [tires]: 'yearly' });
    expect(await place()).toMatchObject({ name: 'Car' });

    await undo();
    expect(await schedules()).toEqual([]);
    expect(await sorted()).toEqual({});
  });

  it('leaves a dismissed payment unsorted, and Undo asks again', async () => {
    await answer('dismissed');
    expect([
      ...parseDismissedSpending(await pref(DISMISSED_SPENDING_PREF)),
    ]).toEqual([tires]);
    expect(await sorted()).toEqual({});
    expect(await place()).toMatchObject({ name: 'Car' });

    await undo();
    expect(
      parseDismissedSpending(await pref(DISMISSED_SPENDING_PREF)).size,
    ).toBe(0);
  });

  it('writes nothing once the payment is elsewhere or gone', async () => {
    expect(await answer('oneOff', 'another')).toEqual({ error: 'changed' });
    await db.deleteTransaction({ id: tires });
    expect(await answer('usual')).toEqual({ error: 'changed' });
    expect(await pref(OUTSIDE_MONTH_GROUPS_PREF)).toBeUndefined();
    expect(await pref(SORTED_SPENDING_PREF)).toBeUndefined();
  });
});

describe('budget/remember-spending', () => {
  const remember = app.handlers['budget/remember-spending'];

  it('keeps the others, and forgets with null', async () => {
    await remember({ transactionId: 'other', kind: 'oneOff' });
    await remember({ transactionId: tires, kind: 'usual' });
    expect(await sorted()).toEqual({ other: 'oneOff', [tires]: 'usual' });
    await remember({ transactionId: tires, kind: null });
    expect(await sorted()).toEqual({ other: 'oneOff' });
    await undo();
    expect(await sorted()).toEqual({ other: 'oneOff', [tires]: 'usual' });
  });
});
