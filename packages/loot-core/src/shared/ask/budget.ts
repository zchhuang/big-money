import { getCurrency } from '#shared/currencies';
import * as monthUtils from '#shared/months';
import type { Query } from '#shared/query';
import { integerToAmount } from '#shared/util';
import { buildAccounts } from '#shared/wealth/buildAccounts';
import { readWealthLedger } from '#shared/wealth/readLedger';
import { isNotServed } from '#shared/wealth/wealthSources';
import type { WealthSources } from '#shared/wealth/wealthSources';
import type { AccountEntity, BankConnectionFreshness } from '#types/models';

import type { AskPrivacy, AskSend, Freshness, Money } from './models';
import { cleanAccountName, cleanText } from './text';

type Served<T> = { data: T } | { error: string };
export type AskSources = WealthSources<BankConnectionFreshness>;

/** Runs `read` once, however often its result is asked for. */
function once<T>(read: () => Promise<T>) {
  let result: Promise<T> | undefined;
  return () => (result ??= read());
}

/**
 * The open budget as the questions read it. One is made for each question,
 * so nothing is kept from one to the next.
 */
export function openBudget(
  send: AskSend,
  {
    privacy,
    syncedAt,
    today = monthUtils.currentDay(),
  }: { privacy: AskPrivacy; syncedAt: string | null; today?: string },
) {
  const query = (query: Query): Promise<{ data: unknown }> =>
    send('query', query.serialize());
  const prefs = once(() => send('preferences/get'));
  const accounts = once(async (): Promise<AccountEntity[]> =>
    send('accounts-get'),
  );
  const payees = once(() => send('payees-get'));
  const categories = once(async () => (await send('get-categories')).grouped);

  // As the app reads them, except that a read-only key learns only how fresh
  // a connection is.
  const sources = once(async (): Promise<AskSources> => {
    const failures: AskSources['failures'] = [];
    async function part<T, None>(
      name: AskSources['failures'][number]['part'],
      request: Promise<Served<T>>,
      none: None,
    ): Promise<T | None | null> {
      const reason = await request.then(
        result => ('error' in result ? result.error : null),
        () => 'internal',
      );
      if (reason === null) {
        const result = await request;
        if ('data' in result) return result.data;
      }
      if (reason !== null && isNotServed(reason)) return none;
      failures.push({ part: name, reason: reason ?? 'internal' });
      return null;
    }
    const [list, connections, portfolio] = await Promise.all([
      part('accounts', send('financial-accounts-get'), []),
      part('connections', send('bank-freshness-get'), []),
      part('portfolio', send('portfolio-overview-get'), null),
    ]);
    return { accounts: list, connections, portfolio, failures };
  });

  const wealth = once(async () => {
    const list = await accounts();
    const ids = list.map(({ id }) => id);
    const [ledger, read, choices] = await Promise.all([
      readWealthLedger(
        {
          query,
          checkBalance: accountId =>
            send('financial-balance-check', { accountId }),
        },
        ids,
        today,
      ),
      sources(),
      prefs(),
    ]);
    return buildAccounts({
      accounts: list,
      ledger,
      sources: read,
      choices: Object.fromEntries(
        ids.map(id => [id, choices[`wealth-class-${id}`]]),
      ),
    });
  });

  /** What each account is called in an answer. */
  const labels = once(async () => {
    const used = new Map<string, number>();
    return new Map(
      (await accounts()).map(({ id, name }, index) => {
        if (privacy.hideAccounts) return [id, `Account ${index + 1}`];
        // Two that differ only by their digits still have to be told apart.
        const label = cleanAccountName(name);
        const count = (used.get(label) ?? 0) + 1;
        used.set(label, count);
        return [id, count > 1 ? `${label} (${count})` : label];
      }),
    );
  });

  /** Text typed by someone, with the names the person hides taken out. */
  async function text(value: string | null | undefined) {
    if (!value || !privacy.hideAccounts) return cleanText(value);
    const names = await labels();
    return cleanText(
      (await accounts())
        .filter(({ name }) => name.trim().length > 2)
        .sort((a, b) => b.name.length - a.name.length)
        .reduce(
          (result, { id, name }) =>
            result.replaceAll(name, names.get(id) ?? 'Account'),
          value,
        ),
    );
  }

  async function currency() {
    const code = (await prefs()).defaultCurrencyCode ?? '';
    const { decimalPlaces } = getCurrency(code);
    return {
      name: code || 'not set in the budget',
      money: (amount: number | null): Money =>
        // Adding zero turns -0 into 0.
        amount === null ? null : integerToAmount(amount, decimalPlaces) + 0,
    };
  }

  async function freshness(): Promise<Freshness> {
    const { accounts: served, connections } = await sources();
    return {
      budgetSyncedAt: syncedAt,
      banks:
        connections === null || (connections.length === 0 && served?.length)
          ? 'unknown'
          : connections.length === 0
            ? 'none'
            : {
                oldestRefreshAt: connections.some(
                  ({ health }) => health.lastSuccessAt === null,
                )
                  ? null
                  : (connections
                      .map(({ health }) => health.lastSuccessAt)
                      .sort()[0] ?? null),
                needAttention: connections.filter(({ health }) =>
                  ['stale', 'action_needed'].includes(health.state),
                ).length,
              },
    };
  }

  return {
    send,
    query,
    today,
    privacy,
    prefs,
    accounts,
    payees,
    categories,
    sources,
    wealth,
    labels,
    text,
    currency,
    freshness,
    async rows<T>(request: Query) {
      return (await query(request)).data as T[];
    },
  };
}

export type AskBudget = ReturnType<typeof openBudget>;
