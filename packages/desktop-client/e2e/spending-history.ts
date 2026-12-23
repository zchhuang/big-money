import type { Page } from '@playwright/test';

/**
 * Fills the open, empty budget with an invented half year: from June 18, 2016,
 * so June is not whole, up to the tests' today, January 1, 2017. In it are a
 * rent that never changes, a bill each quarter, a repair that puts one month
 * out of line, and purchases without a category.
 */
export async function addSpendingHistory(page: Page) {
  await page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: <T = string>(name: string, args?: unknown) => Promise<T>;
    };
    const account = await send('account-create', { name: 'Sample Checking' });
    const rows: unknown[] = [];
    const add = (
      date: string,
      amount: number,
      category: string | null,
      payee: string | null = null,
      isStartingBalance = false,
    ) =>
      rows.push({
        id: crypto.randomUUID(),
        account,
        date,
        amount: amount * 100,
        category,
        payee,
        cleared: true,
        starting_balance_flag: isStartingBalance,
      });

    const months = ['07', '08', '09', '10', '11', '12'].map(m => `2016-${m}`);
    const living = await send('category-group-create', { name: 'Living' });
    const home = await send('category-group-create', { name: 'Home' });
    const category = (name: string, groupId: string) =>
      send('category-create', { name, groupId });
    const payee = (name: string) => send('payee-create', { name });

    const groceries = await category('Groceries', living);
    const monthly: Array<[string, number[]]> = [
      [groceries, [436, 478, 412, 455, 443, 461]],
      [await category('Eating out', living), [210, 260, 305, 240, 290, 265]],
      [await category('Getting around', living), [92, 80, 85, 96, 88, 91]],
    ];
    for (const [id, totals] of monthly) {
      totals.forEach((total, index) => {
        for (const day of ['05', '12', '19', '26']) {
          add(`${months[index]}-${day}`, -total / 4, id);
        }
      });
    }
    const car = await category('Car', living);
    const garage = await payee('Sample Garage');
    for (const month of months) add(`${month}-14`, -60, car);
    add('2016-09-21', -840, car, garage);

    const rent = await category('Rent', home);
    const landlord = await payee('Sample Landlord');
    for (const month of months) add(`${month}-01`, -1450, rent, landlord);
    const insurance = await category('Insurance', home);
    const insurer = await payee('Sample Insurance');
    for (const month of ['2016-07', '2016-10']) {
      add(`${month}-09`, -270, insurance, insurer);
    }

    const { list } = await send<{
      list: Array<{ id: string; name: string; is_income?: boolean }>;
    }>('get-categories');
    const income = list.find(entry => entry.is_income)!.id;
    add('2016-06-18', 4000, income, null, true);
    add('2016-06-22', -130, groceries);
    for (const month of months) add(`${month}-28`, 3600, income);
    for (const date of ['2016-08-11', '2016-10-23', '2016-11-17']) {
      add(date, -70, null);
    }
    await send('transactions-batch-update', {
      added: rows,
      runTransfers: false,
    });
  });
}

/**
 * Fills the open, empty budget with an invented year for budget setup: every
 * month of 2016, whole, up to the tests' today, January 1, 2017. Steady and
 * varied spending in four groups, a December of many presents, and the lumps setup asks about: a yearly
 * premium paid once, in March; a tax payment in April; a car repair in
 * October; a water heater in August; and 5,000 moved to an off-budget
 * brokerage in February and August.
 */
export async function addYearOfSpending(page: Page) {
  await page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: <T = string>(name: string, args?: unknown) => Promise<T>;
    };
    const account = await send('account-create', { name: 'Sample Checking' });
    const brokerage = await send('account-create', {
      name: 'Sample Brokerage',
      offBudget: true,
    });
    const rows: unknown[] = [];
    const transfers: unknown[] = [];
    const add = (
      date: string,
      amount: number,
      category: string | null,
      payee: string | null = null,
      list = rows,
    ) =>
      list.push({
        id: crypto.randomUUID(),
        account,
        date,
        amount: Math.round(amount * 100),
        category,
        payee,
        cleared: true,
      });

    const months = Array.from(
      { length: 12 },
      (_, index) => `2016-${String(index + 1).padStart(2, '0')}`,
    );
    const group = (name: string) => send('category-group-create', { name });
    const category = (name: string, groupId: string) =>
      send('category-create', { name, groupId });
    const payee = (name: string) => send('payee-create', { name });

    const home = await group('Home');
    const food = await group('Food');
    const around = await group('Getting around');
    const living = await group('Living');
    const saving = await group('Saving');

    const monthly: Array<[string, number[], string[]]> = [
      [await category('Rent', home), Array(12).fill(1850), ['01']],
      [
        await category('Power', home),
        [151, 136, 118, 104, 88, 93, 120, 135, 128, 101, 95, 142],
        ['18'],
      ],
      [
        await category('Home upkeep', home),
        [75, 22, 90, 55, 30, 68, 85, 60, 45, 70, 95, 40],
        ['12'],
      ],
      [
        await category('Groceries', food),
        [436, 478, 412, 455, 443, 461, 429, 447, 438, 420, 452, 471],
        ['05', '12', '19', '26'],
      ],
      [
        await category('Eating out', food),
        [268, 312, 241, 295, 262, 274, 251, 301, 288, 240, 265, 310],
        ['08', '22'],
      ],
      [
        await category('Fuel', around),
        [141, 152, 119, 124, 130, 136, 148, 122, 131, 127, 129, 128],
        ['10', '24'],
      ],
      [
        await category('Subscriptions', living),
        [46, 46, 46, 48, 48, 48, 48, 48, 48, 48, 48, 48],
        ['03'],
      ],
      [
        await category('Gifts', living),
        [30, 25, 40, 60, 35, 50, 40, 45, 55, 38, 47, 45],
        ['15'],
      ],
    ];
    for (const [id, totals, days] of monthly) {
      totals.forEach((total, index) => {
        for (const day of days) {
          add(`${months[index]}-${day}`, -total / days.length, id);
        }
      });
    }
    // December's presents: many purchases, not one.
    for (const day of ['02', '06', '10', '17', '21']) {
      add(`2016-12-${day}`, -103, monthly[7][0]);
    }
    const car = await category('Car', around);
    for (const month of months) add(`${month}-14`, -60, car);
    add('2016-10-21', -840, car, await payee('Sample Garage'));
    add('2016-08-09', -1900, monthly[2][0], await payee('Sample Plumbing'));
    const insurance = await category('Insurance', around);
    add('2016-03-11', -1140, insurance, await payee('Sample Insurer'));
    const taxes = await category('Taxes', living);
    add('2016-04-15', -6200, taxes, await payee('Sample Tax Office'));

    const investing = await category('Investing', saving);
    const payees =
      await send<Array<{ id: string; transfer_acct?: string }>>('payees-get');
    const toBrokerage = payees.find(
      entry => entry.transfer_acct === brokerage,
    )!.id;
    for (const date of ['2016-02-16', '2016-08-16']) {
      add(date, -5000, investing, toBrokerage, transfers);
    }

    const { list } = await send<{
      list: Array<{ id: string; is_income?: boolean }>;
    }>('get-categories');
    const income = list.find(entry => entry.is_income)!.id;
    rows.push({
      id: crypto.randomUUID(),
      account,
      date: '2016-01-01',
      amount: 8000 * 100,
      category: income,
      cleared: true,
      starting_balance_flag: true,
    });
    for (const month of months) {
      add(`${month}-15`, 3070, income);
      add(`${month}-28`, 3070, income);
    }
    for (const date of ['2016-09-11', '2016-10-23', '2016-11-17']) {
      add(date, -84, null);
    }
    await send('transactions-batch-update', {
      added: rows,
      runTransfers: false,
    });
    // The other side of each is made in the brokerage.
    await send('transactions-batch-update', {
      added: transfers,
      runTransfers: true,
    });
  });
}

/**
 * After `addYearOfSpending`: two new payments that are not like the others.
 * 900 for tires in Car, where a month is 60, and 2,000 moved to the brokerage.
 */
export async function addUnusualPayments(page: Page) {
  await page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: <T = string>(name: string, args?: unknown) => Promise<T>;
    };
    type Named = { id: string; name: string };
    const accounts = await send<Named[]>('accounts-get');
    const accountOf = (name: string) =>
      accounts.find(entry => entry.name === name)!.id;
    const payees =
      await send<Array<{ id: string; transfer_acct?: string }>>('payees-get');
    const { list } = await send<{ list: Named[] }>('get-categories');
    const categoryOf = (name: string) =>
      list.find(entry => entry.name === name)!.id;
    const account = accountOf('Sample Checking');
    await send('transactions-batch-update', {
      added: [
        {
          id: crypto.randomUUID(),
          account,
          date: '2017-01-01',
          amount: -90000,
          category: categoryOf('Car'),
          payee: await send('payee-create', { name: 'Sample Tires' }),
          cleared: true,
        },
      ],
      runTransfers: false,
    });
    await send('transactions-batch-update', {
      added: [
        {
          id: crypto.randomUUID(),
          account,
          date: '2016-12-30',
          amount: -200000,
          category: categoryOf('Investing'),
          payee: payees.find(
            entry => entry.transfer_acct === accountOf('Sample Brokerage'),
          )!.id,
          cleared: true,
        },
      ],
      runTransfers: true,
    });
  });
}
