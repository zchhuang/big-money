import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { app as schedulesApp } from '#server/schedules/app';
import { loadRules } from '#server/transactions/transaction-rules';
import { undo } from '#server/undo';
import {
  OUTSIDE_MONTH_GROUPS_PREF,
  parseOutsideMonthGroups,
  parseSortedSpending,
  SORTED_SPENDING_PREF,
} from '#shared/outside-month';
import { q } from '#shared/query';
import type { SetupPlan } from '#shared/suggested-budget/models';

import { getBudget } from './actions';
import { app } from './app';

const month = '2017-01';
let food: string;
let car: string;
let insurance: string;
let checking: string;
let garage: string;
let insurer: string;
let repair: string;
let transfer: string;
let groceries: string;
let splitRepair: string;
let splitOil: string;

const setUp = (plan: Partial<SetupPlan> = {}) =>
  app.handlers['budget/setup']({
    month,
    amounts: [],
    choices: [],
    yearly: [],
    moveExisting: false,
    ...plan,
  });

async function pref(id: string) {
  return (
    await db.first<{ value: string }>(
      'SELECT value FROM preferences WHERE id = ?',
      [id],
    )
  )?.value;
}

async function categoryOf(id: string) {
  return (
    await db.first<{ category: string | null }>(
      'SELECT category FROM transactions WHERE id = ?',
      [id],
    )
  )?.category;
}

function outsideGroups() {
  return db.all<{ id: string; name: string }>(
    "SELECT id, name FROM category_groups WHERE name = 'Outside the month' AND tombstone = 0",
  );
}

async function categoriesIn(group: string) {
  return (
    await db.all<{ name: string }>(
      'SELECT name FROM categories WHERE cat_group = ? AND tombstone = 0 ORDER BY sort_order',
      [group],
    )
  ).map(({ name }) => name);
}

async function schedules() {
  return db.all<{ id: string; name: string }>(
    'SELECT id, name FROM schedules WHERE tombstone = 0 ORDER BY name',
  );
}

let choices: SetupPlan['choices'];

beforeEach(async () => {
  await global.emptyDatabase()();
  await loadMappings();
  await loadRules();
  // Keeps each schedule's payee and amount readable, as when a budget is open.
  schedulesApp.startServices();
  const living = await db.insertCategoryGroup({ name: 'Living' });
  food = await db.insertCategory({ name: 'Food', cat_group: living });
  car = await db.insertCategory({ name: 'Car', cat_group: living });
  insurance = await db.insertCategory({ name: 'Insurance', cat_group: living });
  checking = await db.insertAccount({ id: 'checking', name: 'Checking' });
  garage = await db.insertPayee({ name: 'Garage' });
  insurer = await db.insertPayee({ name: 'Insurer' });
  const row = { account: checking, date: '2016-11-10' };
  repair = await db.insertTransaction({
    ...row,
    amount: -84_000,
    payee: garage,
    category: car,
  });
  transfer = await db.insertTransaction({
    ...row,
    amount: -500_000,
    category: food,
  });
  groceries = await db.insertTransaction({
    ...row,
    amount: -6_000,
    category: food,
  });
  const parent = await db.insertTransaction({
    ...row,
    amount: -90_000,
    payee: garage,
    is_parent: true,
  });
  splitRepair = await db.insertTransaction({
    ...row,
    amount: -80_000,
    payee: garage,
    category: car,
    is_child: true,
    parent_id: parent,
  });
  splitOil = await db.insertTransaction({
    ...row,
    amount: -10_000,
    payee: garage,
    category: car,
    is_child: true,
    parent_id: parent,
  });
  choices = [
    { transactionId: repair, kind: 'oneOff' },
    { transactionId: transfer, kind: 'moved' },
    { transactionId: groceries, kind: 'usual' },
    { transactionId: splitRepair, kind: 'oneOff' },
  ];
  await app.handlers['budget/budget-amount']({
    category: car,
    month,
    amount: 700,
  });
});

afterEach(() => schedulesApp.stopServices());

describe('budget/setup', () => {
  it('makes the group outside the month and its two categories once', async () => {
    const first = await setUp();
    const second = await setUp();

    const groups = await outsideGroups();
    expect(groups).toHaveLength(1);
    expect(first).toEqual(second);
    expect(first).toMatchObject({ error: null, groupId: groups[0].id });
    expect(await categoriesIn(groups[0].id)).toEqual([
      'One-offs',
      'Moved to investments',
    ]);
    expect([
      ...parseOutsideMonthGroups(await pref(OUTSIDE_MONTH_GROUPS_PREF)),
    ]).toEqual([groups[0].id]);
  });

  it('makes a new group when the one in the pref was deleted', async () => {
    const first = await setUp();
    if (!('groupId' in first)) throw new Error('setup failed');
    await db.deleteCategoryGroup({ id: first.groupId });

    const second = await setUp();
    if (!('groupId' in second)) throw new Error('setup failed');
    expect(second.groupId).not.toBe(first.groupId);
    expect(await categoriesIn(second.groupId)).toHaveLength(2);
    expect(
      parseOutsideMonthGroups(await pref(OUTSIDE_MONTH_GROUPS_PREF)),
    ).toContain(second.groupId);
  });

  it('records the choices but moves nothing without moveExisting', async () => {
    await setUp({ choices, moveExisting: false });

    expect(
      await Promise.all(
        [repair, transfer, groceries, splitRepair, splitOil].map(categoryOf),
      ),
    ).toEqual([car, food, food, car, car]);
    expect(parseSortedSpending(await pref(SORTED_SPENDING_PREF))).toEqual({
      [repair]: 'oneOff',
      [transfer]: 'moved',
      [groceries]: 'usual',
      [splitRepair]: 'oneOff',
    });
  });

  it('moves only the one-offs and moved money with moveExisting, and only the part of a split', async () => {
    const result = await setUp({ choices, moveExisting: true });
    if (!('groupId' in result)) throw new Error('setup failed');

    expect(
      await Promise.all(
        [repair, transfer, groceries, splitRepair, splitOil].map(categoryOf),
      ),
    ).toEqual([
      result.oneOffCategory,
      result.movedCategory,
      food,
      result.oneOffCategory,
      car,
    ]);
  });

  it('lets a later choice for the same payment win', async () => {
    await setUp({ choices: [{ transactionId: repair, kind: 'oneOff' }] });
    await setUp({ choices: [{ transactionId: repair, kind: 'yearly' }] });
    expect(parseSortedSpending(await pref(SORTED_SPENDING_PREF))).toEqual({
      [repair]: 'yearly',
    });
  });

  it('makes a yearly schedule with its category, once per payee and category', async () => {
    const yearly = [
      {
        transactionId: repair,
        payee: insurer,
        category: insurance,
        amount: 114_000,
        nextDate: '2017-03-15',
      },
    ];
    await setUp({ yearly });
    await setUp({ yearly });

    const { data } = await aqlQuery(
      q('schedules').select([
        'name',
        '_payee',
        '_account',
        '_amount',
        '_amountOp',
        '_date',
        '_actions',
      ]),
    );
    expect(data).toEqual([
      expect.objectContaining({
        name: 'Insurer (yearly)',
        _payee: insurer,
        _account: checking,
        _amount: -114_000,
        _amountOp: 'isapprox',
        _date: expect.objectContaining({
          frequency: 'yearly',
          start: '2017-03-15',
        }),
        _actions: expect.arrayContaining([
          { op: 'set', field: 'category', value: insurance },
        ]),
      }),
    ]);
  });

  it('sets the amounts for the month', async () => {
    await setUp({
      amounts: [
        { category: food, amount: 45_000, was: 0 },
        { category: car, amount: 7_000, was: 700 },
      ],
    });
    expect(getBudget({ category: food, month })).toBe(45_000);
    expect(getBudget({ category: car, month })).toBe(7_000);
  });

  it('writes nothing at all once an amount is not the one they saw', async () => {
    const result = await setUp({
      amounts: [
        { category: food, amount: 45_000, was: 0 },
        { category: car, amount: 7_000, was: 0 },
      ],
      choices,
      moveExisting: true,
      yearly: [
        {
          transactionId: repair,
          payee: insurer,
          category: insurance,
          amount: 114_000,
          nextDate: '2017-03-15',
        },
      ],
    });

    expect(result).toEqual({ error: 'changed' });
    expect(await outsideGroups()).toEqual([]);
    expect(await pref(OUTSIDE_MONTH_GROUPS_PREF)).toBeUndefined();
    expect(await pref(SORTED_SPENDING_PREF)).toBeUndefined();
    expect(await categoryOf(repair)).toBe(car);
    expect(await schedules()).toEqual([]);
    expect(getBudget({ category: food, month })).toBe(0);
    expect(getBudget({ category: car, month })).toBe(700);
  });

  it('writes nothing once a category is gone', async () => {
    await db.deleteCategory({ id: food });
    const result = await setUp({
      amounts: [{ category: food, amount: 45_000, was: 0 }],
    });
    expect(result).toEqual({ error: 'changed' });
    expect(await outsideGroups()).toEqual([]);
  });

  it('is taken back whole by one undo', async () => {
    await setUp({
      amounts: [
        { category: food, amount: 45_000, was: 0 },
        { category: car, amount: 7_000, was: 700 },
      ],
      choices,
      moveExisting: true,
      yearly: [
        {
          transactionId: repair,
          payee: insurer,
          category: insurance,
          amount: 114_000,
          nextDate: '2017-03-15',
        },
      ],
    });
    expect(await outsideGroups()).toHaveLength(1);
    expect(await schedules()).toHaveLength(1);

    await undo();

    expect(await outsideGroups()).toEqual([]);
    expect(
      await db.all(
        "SELECT id FROM categories WHERE name IN ('One-offs', 'Moved to investments') AND tombstone = 0",
      ),
    ).toEqual([]);
    expect(
      parseOutsideMonthGroups(await pref(OUTSIDE_MONTH_GROUPS_PREF)).size,
    ).toBe(0);
    expect(parseSortedSpending(await pref(SORTED_SPENDING_PREF))).toEqual({});
    expect(
      await Promise.all(
        [repair, transfer, groceries, splitRepair, splitOil].map(categoryOf),
      ),
    ).toEqual([car, food, food, car, car]);
    expect(await schedules()).toEqual([]);
    expect(getBudget({ category: food, month })).toBe(0);
    expect(getBudget({ category: car, month })).toBe(700);
  });
});
