// @ts-strict-ignore
import * as nodeFs from 'node:fs';
import * as os from 'node:os';
import * as nodePath from 'node:path';

import { deserializeClock, getClock } from '@actual-app/crdt';
import { v4 as uuidv4 } from 'uuid';

import { expectSnapshotWithDiffer } from '#mocks/util';
import * as asyncStorage from '#platform/server/asyncStorage';
import * as connection from '#platform/server/connection';
import * as fs from '#platform/server/fs';
import * as sqlite from '#platform/server/sqlite';
import * as monthUtils from '#shared/months';

import * as budgetActions from './budget/actions';
import * as budget from './budget/base';
import { exportBuffer } from './cloud-storage';
import * as db from './db';
import { handlers } from './main';
import {
  disableGlobalMutations,
  enableGlobalMutations,
  runHandler,
  runMutator,
} from './mutators';
import * as prefs from './prefs';
import * as sheet from './sheet';
import { safeUnzip } from './util/zip';

vi.mock('./post');

beforeEach(async () => {
  await global.emptyDatabase()();
  disableGlobalMutations();
});

afterEach(async () => {
  await runHandler(handlers['close-budget']);
  connection.resetEvents();
  enableGlobalMutations();
  global.currentMonth = null;
});

async function createTestBudget(
  name,
  { id = 'test-budget', metadata = {} } = {},
) {
  const templatePath = fs.join(__dirname, '/../mocks/files', name);
  const budgetPath = fs.join(__dirname, '/../mocks/files/budgets', id);
  fs._setDocumentDir(fs.join(budgetPath, '..'));

  await fs.mkdir(budgetPath);
  const template = JSON.parse(
    await fs.readFile(fs.join(templatePath, 'metadata.json')),
  );
  await fs.writeFile(
    fs.join(budgetPath, 'metadata.json'),
    JSON.stringify({ ...template, id, ...metadata }),
  );
  await fs.copyFile(
    fs.join(templatePath, 'db.sqlite'),
    fs.join(budgetPath, 'db.sqlite'),
  );
}

describe('Budgets', () => {
  afterEach(async () => {
    fs._setDocumentDir(null);
    vi.mocked(asyncStorage.getItem).mockReset();
    for (const id of ['test-budget', 'theirs-budget', 'untagged-budget']) {
      const budgetPath = fs.join(__dirname, '/../mocks/files/budgets', id);
      if (await fs.exists(budgetPath)) {
        await fs.removeDirRecursively(budgetPath);
      }
    }
  });

  describe('per-account local copies', () => {
    // asyncStorage is an automatic mock here; only the signed-in account
    // matters to these tests.
    function signInAs(userId) {
      vi.mocked(asyncStorage.getItem).mockImplementation(async key =>
        key === 'account-user-id' ? userId : undefined,
      );
    }
    async function readMetadata(id) {
      return JSON.parse(
        await fs.readFile(
          fs.join(__dirname, '/../mocks/files/budgets', id, 'metadata.json'),
        ),
      );
    }

    async function seedThreeBudgets() {
      await createTestBudget('default-budget-template', {
        metadata: { accountUserId: 'user-a', budgetName: 'Mine' },
      });
      await createTestBudget('default-budget-template', {
        id: 'theirs-budget',
        metadata: { accountUserId: 'user-b', budgetName: 'Theirs' },
      });
      await createTestBudget('default-budget-template', {
        id: 'untagged-budget',
        metadata: { budgetName: 'Untagged' },
      });
    }

    test('reopens the last budget only for a signed-in account when one is required', async () => {
      await createTestBudget('default-budget-template', {
        id: 'untagged-budget',
        metadata: { budgetName: 'Untagged' },
      });
      vi.mocked(asyncStorage.getItem).mockImplementation(async key =>
        key === 'lastBudget' ? 'untagged-budget' : undefined,
      );
      const handler = handlers['get-last-opened-backup'];
      expect(await runHandler(handler, { requireAccount: true })).toBe(null);
      expect(await runHandler(handler, {})).toBe('untagged-budget');

      vi.mocked(asyncStorage.getItem).mockImplementation(async key =>
        key === 'lastBudget'
          ? 'untagged-budget'
          : key === 'account-user-id'
            ? 'user-a'
            : undefined,
      );
      expect(await runHandler(handler, { requireAccount: true })).toBe(
        'untagged-budget',
      );
    });

    test("lists only the signed-in account's budgets", async () => {
      await seedThreeBudgets();
      signInAs('user-a');

      const budgets = await runHandler(handlers['get-budgets']);

      expect(budgets.map(b => b.id)).toEqual(['test-budget']);
    });

    test('lists only untagged budgets when nobody is signed in', async () => {
      await seedThreeBudgets();

      const budgets = await runHandler(handlers['get-budgets']);

      expect(budgets.map(b => b.id)).toEqual(['untagged-budget']);
    });

    test("refuses to open another account's budget", async () => {
      await seedThreeBudgets();
      signInAs('user-a');

      const { error } = await runHandler(handlers['load-budget'], {
        id: 'theirs-budget',
      });

      expect(error).toBe('budget-not-found');
      expect(prefs.getPrefs()).toBe(null);
      expect(db.getDatabase()).toBe(null);
      expect((await readMetadata('theirs-budget')).accountUserId).toBe(
        'user-b',
      );
    });

    test('drops a stored session token on open and keeps it and the tag out of exports', async () => {
      await createTestBudget('default-budget-template', {
        metadata: { accountUserId: 'user-a', userId: 'stored-session-token' },
      });
      signInAs('user-a');

      const { error } = await runHandler(handlers['load-budget'], {
        id: 'test-budget',
      });
      expect(error).toBe(undefined);
      expect(prefs.getPrefs().userId).toBe(undefined);

      vi.stubEnv(
        'ACTUAL_DATA_DIR',
        fs.join(__dirname, '/../mocks/files/budgets'),
      );
      // The zip format cannot hold the suite's fixed 1970 clock.
      global.restoreDateNow();
      let entries;
      try {
        entries = safeUnzip((await exportBuffer()).data);
      } finally {
        global.restoreFakeDateNow();
        vi.unstubAllEnvs();
      }
      const exported = JSON.parse(
        Buffer.from(entries['metadata.json']).toString('utf8'),
      );
      expect(exported.id).toBe('test-budget');
      expect(exported).not.toHaveProperty('userId');
      expect(exported).not.toHaveProperty('accountUserId');
    });

    test("keeps a replacement's undo record, which belongs to this device, out of exports", async () => {
      await createTestBudget('default-budget-template');
      const { error } = await runHandler(handlers['load-budget'], {
        id: 'test-budget',
      });
      expect(error).toBe(undefined);
      db.execQuery(
        'CREATE TABLE IF NOT EXISTS big_money_replacements (account TEXT PRIMARY KEY, node TEXT NOT NULL, record TEXT NOT NULL)',
      );
      db.runQuery(
        "INSERT INTO big_money_replacements VALUES ('acct', 'node', '{}')",
      );
      vi.stubEnv(
        'ACTUAL_DATA_DIR',
        fs.join(__dirname, '/../mocks/files/budgets'),
      );
      global.restoreDateNow();
      let entries;
      try {
        entries = safeUnzip((await exportBuffer()).data);
      } finally {
        global.restoreFakeDateNow();
        vi.unstubAllEnvs();
      }
      const file = nodePath.join(
        nodeFs.mkdtempSync(nodePath.join(os.tmpdir(), 'export-')),
        'db.sqlite',
      );
      nodeFs.writeFileSync(file, entries['db.sqlite']);
      const exported = await sqlite.openDatabase(file);
      try {
        expect(
          sqlite.runQuery(
            exported,
            "SELECT name FROM sqlite_master WHERE name = 'big_money_replacements'",
            [],
            true,
          ),
        ).toEqual([]);
        // The budget's own data is still there.
        expect(
          sqlite.runQuery(
            exported,
            "SELECT name FROM sqlite_master WHERE name = 'transactions'",
            [],
            true,
          ),
        ).toHaveLength(1);
      } finally {
        sqlite.closeDatabase(exported);
        nodeFs.rmSync(nodePath.dirname(file), { recursive: true, force: true });
      }
    });

    test('gives an untagged budget to the account that opens it', async () => {
      await seedThreeBudgets();
      signInAs('user-a');

      const { error } = await runHandler(handlers['load-budget'], {
        id: 'untagged-budget',
      });

      expect(error).toBe(undefined);
      // savePrefs does not write metadata.json under test, so read the
      // loaded prefs instead.
      expect(prefs.getPrefs().accountUserId).toBe('user-a');
    });
  });

  test('budget is successfully loaded', async () => {
    await createTestBudget('default-budget-template');

    // Grab the clock to compare later
    await db.openDatabase('test-budget');
    const row = await db.first<db.DbClockMessage>(
      'SELECT * FROM messages_clock',
    );

    const { error } = await runHandler(handlers['load-budget'], {
      id: 'test-budget',
    });
    expect(error).toBe(undefined);

    // Make sure the prefs were loaded
    expect(prefs.getPrefs().id).toBe('test-budget');

    // Make sure the clock has been loaded
    expect(getClock()).toEqual(deserializeClock(row.clock));
  });

  test('budget detects out of sync migrations', async () => {
    await createTestBudget('default-budget-template');

    await db.openDatabase('test-budget');
    db.runQuery('INSERT INTO __migrations__ (id) VALUES (1000)');

    const spy = vi.spyOn(console, 'warn').mockImplementation(() => null);

    const { error } = await runHandler(handlers['load-budget'], {
      id: 'test-budget',
    });
    // There should be an error and the budget should be unloaded
    expect(error).toBe('out-of-sync-migrations');
    expect(db.getDatabase()).toBe(null);
    expect(prefs.getPrefs()).toBe(null);

    spy.mockRestore();
  });
});

describe('Accounts', () => {
  test('Transfers are properly updated', async () => {
    await runMutator(async () => {
      await db.insertAccount({ id: 'one', name: 'one' });
      await db.insertAccount({ id: 'two', name: 'two' });
      await db.insertAccount({ id: 'three', name: 'three' });
      await db.insertPayee({
        id: 'transfer-one',
        name: '',
        transfer_acct: 'one',
      });
      await db.insertPayee({
        id: 'transfer-two',
        name: '',
        transfer_acct: 'two',
      });
      await db.insertPayee({
        id: 'transfer-three',
        name: '',
        transfer_acct: 'three',
      });
    });

    const id = 'test-transfer';
    await runHandler(handlers['transaction-add'], {
      id,
      account: 'one',
      amount: 5000,
      payee: 'transfer-two',
      date: '2017-01-01',
    });
    const differ = expectSnapshotWithDiffer(
      await db.all<db.DbTransaction>('SELECT * FROM transactions'),
    );

    await runHandler(handlers['transaction-update'], {
      ...(await db.getTransaction(id)),
      payee: 'transfer-three',
      date: '2017-01-03',
    });
    differ.expectToMatchDiff(
      await db.all<db.DbTransaction>('SELECT * FROM transactions'),
    );

    const transaction = await db.getTransaction(id);
    await runHandler(handlers['transaction-delete'], transaction);
    differ.expectToMatchDiff(
      await db.all<db.DbTransaction>('SELECT * FROM transactions'),
    );
  });
});

describe('Budget', () => {
  test('new budgets should be created', async () => {
    const spreadsheet = await sheet.loadSpreadsheet(db);

    await runMutator(async () => {
      await db.insertCategoryGroup({
        id: 'incomeGroup',
        name: 'incomeGroup',
        is_income: 1,
      });
      await db.insertCategoryGroup({ id: 'group1', name: 'group1' });
      await db.insertCategory({ name: 'foo', cat_group: 'group1' });
      await db.insertCategory({ name: 'bar', cat_group: 'group1' });
    });

    let bounds = await runHandler(handlers['get-budget-bounds']);
    expect(bounds.start).toBe('2016-10');
    expect(bounds.end).toBe('2018-01');
    expect(spreadsheet.meta().createdMonths).toMatchSnapshot();

    // Add a transaction (which needs an account) earlier then the
    // current earliest budget to test if it creates the necessary
    // budgets for the earlier months
    db.runQuery("INSERT INTO accounts (id, name) VALUES ('one', 'boa')");
    await runHandler(handlers['transaction-add'], {
      id: uuidv4(),
      date: '2016-05-06',
      amount: 50,
      account: 'one',
    });

    // Fast-forward in time to a future month and make sure it creates
    // budgets for the months in the future
    global.currentMonth = '2017-02';

    bounds = await runHandler(handlers['get-budget-bounds']);
    expect(bounds.start).toBe('2016-02');
    expect(bounds.end).toBe('2018-02');
    expect(spreadsheet.meta().createdMonths).toMatchSnapshot();

    await new Promise(resolve => spreadsheet.onFinish(resolve));
  });

  test('budget updates when changing a category', async () => {
    const spreadsheet = await sheet.loadSpreadsheet(db);
    function captureChangedCells(func) {
      return new Promise<unknown[]>(resolve => {
        let changed = [];
        const remove = spreadsheet.addEventListener('change', ({ names }) => {
          changed = changed.concat(names);
        });
        func().then(() => {
          remove();
          spreadsheet.onFinish(() => {
            resolve(changed);
          });
        });
      });
    }

    // Force the system to start tracking these months so budgets are
    // automatically updated when adding/deleting categories
    db.runQuery('INSERT INTO created_budgets (month) VALUES (?)', ['2017-01']);
    db.runQuery('INSERT INTO created_budgets (month) VALUES (?)', ['2017-02']);
    db.runQuery('INSERT INTO created_budgets (month) VALUES (?)', ['2017-03']);
    db.runQuery('INSERT INTO created_budgets (month) VALUES (?)', ['2017-04']);

    let categories;
    await captureChangedCells(async () => {
      await runMutator(() =>
        db.insertCategoryGroup({ id: 'group1', name: 'group1' }),
      );
      categories = [
        await runHandler(handlers['category-create'], {
          name: 'foo',
          groupId: 'group1',
        }),
        await runHandler(handlers['category-create'], {
          name: 'bar',
          groupId: 'group1',
        }),
        await runHandler(handlers['category-create'], {
          name: 'baz',
          groupId: 'group1',
        }),
        await runHandler(handlers['category-create'], {
          name: 'biz',
          groupId: 'group1',
        }),
      ];
    });

    db.runQuery("INSERT INTO accounts (id, name) VALUES ('boa', 'boa')");
    const trans = {
      id: 'boa-transaction',
      date: '2017-02-06',
      amount: 5000,
      account: 'boa',
      category: categories[0],
    };
    // Test insertions
    let changed = await captureChangedCells(() =>
      runHandler(handlers['transaction-add'], trans),
    );
    expect(
      changed.sort((a, b) => (a > b ? 1 : a < b ? -1 : 0)),
    ).toMatchSnapshot();
    // Test updates
    changed = await captureChangedCells(async () => {
      await runHandler(handlers['transaction-update'], {
        ...(await db.getTransaction(trans.id)),
        amount: 7000,
      });
    });
    expect(
      changed.sort((a, b) => (a > b ? 1 : a < b ? -1 : 0)),
    ).toMatchSnapshot();
    // Test deletions
    changed = await captureChangedCells(async () => {
      await runHandler(handlers['transaction-delete'], { id: trans.id });
    });
    expect(
      changed.sort((a, b) => (a > b ? 1 : a < b ? -1 : 0)),
    ).toMatchSnapshot();
  });

  test('resetting the budget cache computes each cell at most once', async () => {
    const spreadsheet = await sheet.loadSpreadsheet(db);

    let catId;
    await runMutator(async () => {
      await db.insertCategoryGroup({
        id: 'incomeGroup',
        name: 'incomeGroup',
        is_income: 1,
      });
      await db.insertCategoryGroup({ id: 'group1', name: 'group1' });
      catId = await db.insertCategory({ name: 'foo', cat_group: 'group1' });
      await db.insertCategory({ name: 'bar', cat_group: 'group1' });
    });

    // Creates the budget months, which is what populates `createdMonths`
    await runHandler(handlers['get-budget-bounds']);

    db.runQuery("INSERT INTO accounts (id, name) VALUES ('one', 'boa')");
    await runHandler(handlers['transaction-add'], {
      id: uuidv4(),
      date: '2017-01-05',
      amount: -3400,
      account: 'one',
      category: catId,
    });
    await runHandler(handlers['budget/budget-amount'], {
      month: '2017-01',
      category: catId,
      amount: 5000,
    });

    await sheet.waitOnSpreadsheet();

    const sheetName = monthUtils.sheetForMonth('2017-01');
    const valuesOf = () =>
      new Map(
        [...spreadsheet.getNodes()].map(([name, node]) => [name, node.value]),
      );
    const before = valuesOf();
    expect(before.get(`${sheetName}!sum-amount-${catId}`)).toBe(-3400);

    let computed = [];
    const remove = spreadsheet.addEventListener('change', ({ names }) => {
      computed = computed.concat(names);
    });
    await runHandler(handlers['reset-budget-cache']);
    remove();

    // Resetting the cache recomputes values, it doesn't change them
    expect(valuesOf()).toEqual(before);

    // Spend totals are seeded from a single grouped query rather than each
    // running its own `SELECT SUM(amount)`
    expect(computed.filter(name => name.includes('!sum-amount-'))).toEqual([]);

    // Everything downstream of the budget inputs used to be computed twice:
    // once when `loadUserBudgets` closed its own transaction, and again for
    // `recomputeAll`
    const seen = new Set();
    const computedTwice = computed.filter(name => {
      const duplicate = seen.has(name);
      seen.add(name);
      return duplicate;
    });
    expect(computedTwice).toEqual([]);

    // Everything else really was recomputed
    expect(computed).toContain(`${sheetName}!to-budget`);
  });
});

describe('Categories', () => {
  test('can be deleted', async () => {
    await sheet.loadSpreadsheet(db);

    await runMutator(async () => {
      await db.insertCategoryGroup({ id: 'group1', name: 'group1' });
      await db.insertCategory({ id: 'foo', name: 'foo', cat_group: 'group1' });
      await db.insertCategory({ id: 'bar', name: 'bar', cat_group: 'group1' });
    });

    let categories = await db.getCategories();
    expect(categories.length).toBe(2);
    expect(categories.find(cat => cat.name === 'foo')).not.toBeNull();
    expect(categories.find(cat => cat.name === 'bar')).not.toBeNull();
    await runHandler(handlers['category-delete'], { id: 'foo' });

    categories = await db.getCategories();
    expect(categories.length).toBe(1);
    expect(categories.find(cat => cat.name === 'bar')).not.toBeNull();
  });

  test('transfers properly when deleted', async () => {
    await sheet.loadSpreadsheet(db);

    const transId = await runMutator(async () => {
      await db.insertCategoryGroup({ id: 'group1', name: 'group1' });
      await db.insertCategoryGroup({ id: 'group1b', name: 'group1b' });
      await db.insertCategoryGroup({
        id: 'group2',
        name: 'group2',
        is_income: 1,
      });
      await db.insertCategory({ id: 'foo', name: 'foo', cat_group: 'group1' });
      await db.insertCategory({ id: 'bar', name: 'bar', cat_group: 'group1b' });
      await db.insertCategory({
        id: 'income1',
        name: 'income1',
        is_income: 1,
        cat_group: 'group2',
      });
      await db.insertCategory({
        id: 'income2',
        name: 'income2',
        is_income: 1,
        cat_group: 'group2',
      });

      return await db.insertTransaction({
        date: '2017-01-01',
        account: 'acct',
        amount: 4500,
        category: 'foo',
      });
    });

    await budget.createAllBudgets();

    // Set a budget value for the category `foo` of 1000
    const sheetName = monthUtils.sheetForMonth('2018-01');
    await budgetActions.setBudget({
      category: 'foo',
      month: '2018-01',
      amount: 1000,
    });
    expect(sheet.getCellValue(sheetName, 'group-budget-group1')).toBe(1000);
    expect(sheet.getCellValue(sheetName, 'group-budget-group1b')).toBe(0);

    // Make sure the transaction has a category of `foo`
    let trans = await db.getTransaction(transId);
    expect(trans.category).toBe('foo');

    await runHandler(handlers['category-delete'], {
      id: 'foo',
      transferId: 'bar',
    });

    // Make sure the transaction has been updated
    trans = await db.getTransaction(transId);
    expect(trans.category).toBe('bar');

    // Make sure the budget value was transferred
    expect(sheet.getCellValue(sheetName, 'group-budget-group1')).toBe(0);
    expect(sheet.getCellValue(sheetName, 'group-budget-group1b')).toBe(1000);

    // Transfering an income category to an expense just doesn't make
    // sense. Make sure this doesn't do anything.
    await expect(
      runHandler(handlers['category-delete'], {
        id: 'income1',
        transferId: 'bar',
      }),
    ).rejects.toThrow('Cannot transfer between income and expense categories.');

    let categories = await db.getCategories();
    expect(categories.find(cat => cat.id === 'income1')).toBeDefined();

    // Make sure you can delete income categories
    await runHandler(handlers['category-delete'], {
      id: 'income1',
      transferId: 'income2',
    });

    categories = await db.getCategories();
    expect(categories.find(cat => cat.id === 'income1')).not.toBeDefined();
  });

  test('do not count as overspent when deleted', async () => {
    await sheet.loadSpreadsheet(db);

    await runMutator(async () => {
      await db.insertCategoryGroup({ id: 'group1', name: 'group1' });
      await db.insertCategoryGroup({
        id: 'group2',
        name: 'income',
        is_income: 1,
      });
      await db.insertCategory({ id: 'foo', name: 'foo', cat_group: 'group1' });
      await db.insertCategory({ id: 'bar', name: 'bar', cat_group: 'group1' });
      await db.insertAccount({ id: 'acct', name: 'acct' });

      // A deposit straight into the category, like a refund
      await db.insertTransaction({
        date: '2017-01-01',
        account: 'acct',
        amount: 10000,
        category: 'foo',
      });
    });

    await budget.createAllBudgets();

    // Move 1000 from `foo` to `bar`, which leaves `foo` with a negative
    // budgeted amount
    await budgetActions.setBudget({
      category: 'foo',
      month: '2017-01',
      amount: -1000,
    });
    await budgetActions.setBudget({
      category: 'bar',
      month: '2017-01',
      amount: 1000,
    });
    await sheet.waitOnSpreadsheet();

    const nextSheetName = monthUtils.sheetForMonth('2017-02');
    expect(sheet.getCellValue(nextSheetName, 'last-month-overspent')).toBe(0);
    const toBudget = sheet.getCellValue(nextSheetName, 'to-budget');

    await runHandler(handlers['category-delete'], {
      id: 'foo',
      transferId: 'bar',
    });
    await sheet.waitOnSpreadsheet();

    // The deleted category should not leave any overspending behind
    expect(sheet.getCellValue(nextSheetName, 'last-month-overspent')).toBe(0);
    expect(sheet.getCellValue(nextSheetName, 'to-budget')).toBe(toBudget);
  });
});
