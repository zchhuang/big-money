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
