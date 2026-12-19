import type { Page } from '@playwright/test';

/**
 * As budget setup leaves it (L064): a group outside the month with an 840
 * one-off and 5,000 moved to the Roth IRA in January 2017, and a 600 repair
 * of December 2016 sorted as a one-off but left in Food.
 */
export async function keepOutsideTheMonth(page: Page) {
  await page.evaluate(async () => {
    const { $send: send } = window as unknown as {
      $send: (name: string, args?: unknown) => Promise<never>;
    };
    type Named = { id: string; name: string };
    const accounts: Named[] = await send('accounts-get');
    const idOf = (name: string) =>
      accounts.find(entry => entry.name === name)!.id;
    const payees: Array<{ id: string; transfer_acct: string | null }> =
      await send('payees-get');
    const toIra = payees.find(
      ({ transfer_acct }) => transfer_acct === idOf('Roth IRA'),
    )!.id;
    const { grouped }: { grouped: Array<Named & { categories: Named[] }> } =
      await send('get-categories');
    const food = grouped
      .flatMap(({ categories }) => categories)
      .find(({ name }) => name === 'Food')!.id;

    const group: string = await send('category-group-create', {
      name: 'Outside the month',
    });
    const oneOffs: string = await send('category-create', {
      name: 'One-offs',
      groupId: group,
    });
    const moved: string = await send('category-create', {
      name: 'Moved to investments',
      groupId: group,
    });
    const repair = crypto.randomUUID();
    const account = idOf('Bank of America');
    await send('transactions-batch-update', {
      added: [
        {
          id: crypto.randomUUID(),
          account,
          category: oneOffs,
          date: '2017-01-05',
          amount: -84000,
          notes: 'New washing machine',
        },
        {
          id: crypto.randomUUID(),
          account,
          category: moved,
          payee: toIra,
          date: '2017-01-06',
          amount: -500000,
        },
        {
          id: repair,
          account,
          category: food,
          date: '2016-12-12',
          amount: -60000,
          notes: 'Oven repair',
        },
      ],
    });
    await send('preferences/save', {
      id: 'budget-outside-month-groups',
      value: JSON.stringify([group]),
    });
    await send('preferences/save', {
      id: 'budget-sorted-spending',
      value: JSON.stringify({ [repair]: 'oneOff' }),
    });
  });
}
