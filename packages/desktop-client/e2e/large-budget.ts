import type { Page } from '@playwright/test';

// Fills the open demo budget with invented transactions, the same ones every
// time, to measure pages that list them. Rows say `load <n>` in their
// notes, and one in a thousand also says `LARGE_BUDGET_NEEDLE`.

export const LARGE_BUDGET_NEEDLE = 'needle';
/** One row in this many has the needle. */
const NEEDLE_EVERY = 1000;

export type LargeBudget = {
  /** The account with a third of the new rows. */
  account: string;
  accountName: string;
  /** Rows added, with both sides of a transfer and every part of a split. */
  added: number;
};

export async function fillLargeBudget(
  page: Page,
  count: number,
): Promise<LargeBudget> {
  return page.evaluate(
    async ({ count, needle, needleEvery }) => {
      const { $send: send } = window as unknown as {
        $send: <T>(name: string, args?: unknown) => Promise<T>;
      };
      type Row = { id: string; [field: string]: unknown };

      const accounts = (
        await send<Array<{ id: string; name: string; closed: 0 | 1 }>>(
          'accounts-get',
        )
      ).filter(account => !account.closed);
      const payees =
        await send<Array<{ id: string; transfer_acct?: string }>>('payees-get');
      const people = payees.filter(payee => !payee.transfer_acct);
      const { list } = await send<{
        list: Array<{ id: string; is_income?: boolean }>;
      }>('get-categories');
      const categories = list.filter(category => !category.is_income);
      const transferPayee = (account: string) =>
        payees.find(payee => payee.transfer_acct === account)?.id ?? null;

      const lastDay = Date.UTC(2016, 11, 31);
      let rows: Row[] = [];
      let added = 0;
      const flush = async () => {
        await send('transactions-batch-update', {
          added: rows,
          runTransfers: false,
        });
        // In parts: the server refuses one upload of them all, and the app would
        // try it again on every page.
        const synced = await send<{ error?: unknown }>('sync');
        if (synced.error) {
          throw new Error(`Could not sync: ${JSON.stringify(synced.error)}`);
        }
        added += rows.length;
        rows = [];
      };

      for (let i = 0; added + rows.length < count; i++) {
        const account = accounts[i % 3 === 0 ? 0 : i % accounts.length].id;
        // About 27 a day, over five years and more.
        const daysBack = Math.floor(i / 22);
        const hasNeedle = i % needleEvery === 0;
        const row: Row = {
          id: crypto.randomUUID(),
          account,
          date: new Date(lastDay - daysBack * 86_400_000)
            .toISOString()
            .slice(0, 10),
          amount: i % 17 === 0 ? 100_000 + i : -(500 + ((i * 37) % 20_000)),
          payee: people[i % people.length].id,
          category: i % 40 === 0 ? null : categories[i % categories.length].id,
          notes: hasNeedle ? `load ${i} ${needle}` : `load ${i}`,
          cleared: daysBack > 5,
          reconciled: daysBack > 60,
          sort_order: lastDay - i,
        };

        if (i % 25 === 1) {
          const other = accounts[(i + 1) % accounts.length].id;
          if (other !== account) {
            const otherId = crypto.randomUUID();
            rows.push({
              ...row,
              id: otherId,
              account: other,
              amount: -Number(row.amount),
              payee: transferPayee(account),
              notes: `other side of ${i}`,
              category: null,
              transfer_id: row.id,
            });
            Object.assign(row, {
              payee: transferPayee(other),
              category: null,
              transfer_id: otherId,
            });
          }
        } else if (i % 25 === 2) {
          const first = Math.trunc(Number(row.amount) / 3);
          row.is_parent = true;
          row.category = null;
          [first, Number(row.amount) - first].forEach((amount, part) =>
            rows.push({
              id: `${row.id}/${crypto.randomUUID()}`,
              parent_id: row.id,
              is_child: true,
              account: row.account,
              date: row.date,
              cleared: row.cleared,
              reconciled: row.reconciled,
              payee: row.payee,
              category: categories[(i + part) % categories.length].id,
              amount,
              sort_order: Number(row.sort_order) - (part + 1) / 10,
            }),
          );
        }
        rows.push(row);
        if (rows.length >= 2000) await flush();
      }
      await flush();
      return {
        account: accounts[0].id,
        accountName: accounts[0].name,
        added,
      };
    },
    { count, needle: LARGE_BUDGET_NEEDLE, needleEvery: NEEDLE_EVERY },
  );
}
