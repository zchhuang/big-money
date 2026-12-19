import { v4 as uuidv4 } from 'uuid';

import { createTestBudget } from '#mocks/budget';
import * as asyncStorage from '#platform/server/asyncStorage';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { handlers } from '#server/main';
import { runHandler } from '#server/mutators';
import * as requests from '#server/post';
import { loadPrefs, savePrefs } from '#server/prefs';
import { app as schedulesApp } from '#server/schedules/app';
import * as sheet from '#server/sheet';
import { loadRules } from '#server/transactions/transaction-rules';
import type { BudgetAlertReport, BudgetAlertSettings } from '#types/models';

import { readBudgetAlerts } from './budget-alerts';

// A real budget and its sheet; only the requests to the server are stood in.
const TODAY = '2017-01-01';
const SETTINGS: BudgetAlertSettings = {
  close: 80,
  over: 100,
  month: true,
  categories: [],
};

let account: string;
let food: string;
let rent: string;

async function addCategory(name: string) {
  const { grouped } = await runHandler(handlers['get-categories']);
  const group = grouped.find(({ is_income }) => !is_income)!;
  return runHandler(handlers['category-create'], { name, groupId: group.id });
}

async function setBudget(category: string, amount: number) {
  await runHandler(handlers['budget/budget-amount'], {
    category,
    month: '2017-01',
    amount,
  });
}

async function spend(category: string, amount: number) {
  await runHandler(handlers['transactions-batch-update'], {
    added: [{ id: uuidv4(), account, category, amount: -amount, date: TODAY }],
  });
  await sheet.waitOnSpreadsheet();
}

beforeEach(async () => {
  await global.emptyDatabase()();
  await sheet.loadSpreadsheet(db);
  await loadMappings();
  await loadRules();
  await createTestBudget(handlers);
  account = (await db.first<{ id: string }>(
    'SELECT id FROM accounts WHERE offbudget = 0',
  ))!.id;
  food = await addCategory('Fixture food');
  rent = await addCategory('Fixture rent');
  await sheet.waitOnSpreadsheet();
});
afterEach(async () => {
  await schedulesApp.stopServices();
  vi.restoreAllMocks();
});

describe('readBudgetAlerts', () => {
  it("reports the budgets that are close or over, with the sheet's own figures", async () => {
    await setBudget(food, 50000);
    await spend(food, 20000);
    await spend(food, 25000);
    const sheetOf = async () =>
      new Map(
        (
          await runHandler(handlers['envelope-budget-month'], {
            month: '2017-01',
          })
        ).map(({ name, value }) => [
          name.slice(name.indexOf('!') + 1),
          Number(value),
        ]),
      );
    let cells = await sheetOf();
    const left = cells.get(`leftover-${food}`)!;
    const spent = -cells.get(`sum-amount-${food}`)!;
    expect(spent).toBe(45000);

    const report = await readBudgetAlerts(SETTINGS, TODAY);
    expect(report).toMatchObject({
      today: TODAY,
      currency: { code: 'USD', scale: 2 },
    });
    expect(report.crossings).toContainEqual({
      categoryId: food,
      name: 'Fixture food',
      level: 'close',
      spent,
      limit: spent + left,
      due: 0,
    });

    await spend(food, left + 1000);
    cells = await sheetOf();
    expect(cells.get(`leftover-${food}`)).toBe(-1000);
    expect((await readBudgetAlerts(SETTINGS, TODAY)).crossings).toContainEqual(
      expect.objectContaining({ categoryId: food, level: 'over' }),
    );
  });

  it('does not warn of the one bill a budget is for, until it is over', async () => {
    await setBudget(rent, 95000);
    await spend(rent, 95000);
    const ofRent = async () =>
      (await readBudgetAlerts(SETTINGS, TODAY)).crossings
        .filter(({ categoryId: id }) => id === rent)
        .map(({ level }) => level);
    expect(await ofRent()).toEqual([]);
    await spend(rent, 100);
    expect(await ofRent()).toEqual(['over']);
  });

  it('leaves out a group outside the month and a sorted payment (L064)', async () => {
    const groupId = await runHandler(handlers['category-group-create'], {
      name: 'Outside the month',
    });
    const oneOffs = await runHandler(handlers['category-create'], {
      name: 'One-offs',
      groupId,
    });
    await setBudget(oneOffs, 10000);
    await spend(oneOffs, 84000);
    await setBudget(food, 50000);
    await spend(food, 10000);
    const sorted = uuidv4();
    await runHandler(handlers['transactions-batch-update'], {
      added: [
        { id: sorted, account, category: food, amount: -35000, date: TODAY },
      ],
    });
    await sheet.waitOnSpreadsheet();
    // The test budget's own categories have random figures: only these two
    // are this test's.
    const ids = async () =>
      (await readBudgetAlerts({ ...SETTINGS, month: false }, TODAY)).crossings
        .map(({ categoryId }) => categoryId)
        .filter(id => id === food || id === oneOffs)
        .sort();
    expect(await ids()).toEqual([food, oneOffs].sort());

    await runHandler(handlers['preferences/save'], {
      id: 'budget-outside-month-groups',
      value: JSON.stringify([groupId]),
    });
    await runHandler(handlers['preferences/save'], {
      id: 'budget-sorted-spending',
      value: JSON.stringify({ [sorted]: 'oneOff' }),
    });
    expect(await ids()).toEqual([]);
  });
});

describe('alerts-budget-report', () => {
  let posted: BudgetAlertReport[];
  let limits: BudgetAlertSettings & { enabled: boolean };

  beforeEach(async () => {
    await loadPrefs();
    await savePrefs({ cloudFileId: 'budget-file' });
    vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
    posted = [];
    limits = { enabled: true, ...SETTINGS };
    vi.spyOn(requests, 'getJSON').mockImplementation(async () => ({
      profile: { 'budget.limit': limits },
    }));
    vi.spyOn(requests, 'post').mockImplementation(async (url, report) => {
      if (!String(url).endsWith('/alerts/budget')) {
        throw new Error(`Unexpected request: ${String(url)}`);
      }
      posted.push(report as BudgetAlertReport);
      return { raised: 0 };
    });
  });
  const report = () => runHandler(handlers['alerts-budget-report']);

  it('reports again only when something changed', async () => {
    await setBudget(food, 50000);
    expect(await report()).toEqual({ sent: true });
    expect(await report()).toEqual({ sent: false });
    await spend(food, 60000);
    expect(await report()).toEqual({ sent: true });
    expect(
      posted.map(({ crossings }) =>
        crossings.some(({ categoryId }) => categoryId === food),
      ),
    ).toEqual([false, true]);
  });

  it('sends nothing with the alerts off, or signed out', async () => {
    limits = { ...limits, enabled: false };
    expect(await report()).toEqual({ sent: false });
    limits = { ...limits, enabled: true };
    vi.mocked(asyncStorage.getItem).mockResolvedValue(undefined);
    expect(await report()).toEqual({ sent: false });
    expect(posted).toEqual([]);
  });
});
