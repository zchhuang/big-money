import { TO_REVIEW_FILTER } from '#shared/categorization/to-review';
import * as monthUtils from '#shared/months';
import { q } from '#shared/query';
import { isReporting, linksByAccount } from '#shared/wealth/wealthSources';

import type { AskBudget } from './budget';
import type { Answered } from './models';
import { readBudget } from './months';
import { readSchedules } from './upcoming';

/** How fresh each account is, and what waits for the person. */
export async function checkup(budget: AskBudget): Promise<Answered> {
  const { today } = budget;
  const [accounts, labels, sources, schedules, read] = await Promise.all([
    budget.wealth(),
    budget.labels(),
    budget.sources(),
    readSchedules(budget),
    readBudget(budget, monthUtils.getMonth(today), 1),
  ]);
  const toReview = await budget.rows<{ id: string }>(
    q('transactions').filter(TO_REVIEW_FILTER).select('id'),
  );
  const links = linksByAccount(sources);
  const latest = (list: ReadonlyArray<string | null>) =>
    list
      .filter(value => value !== null)
      .sort()
      .at(-1) ?? null;
  const open = accounts.filter(
    ({ closed, continuedBy }) => !closed && continuedBy === null,
  );

  return {
    period: null,
    leftOut: [
      'Suggestions, dismissals and alerts are kept elsewhere, so the app can show other counts.',
      ...(sources.failures.length > 0
        ? ['The server could not give all bank data.']
        : []),
    ],
    data: {
      accounts: open.map(({ id, balance, disagreement, lastChangedOn }) => {
        const linked = links.get(id) ?? [];
        return {
          name: labels.get(id),
          ...(linked.length === 0
            ? { source: sources.accounts === null ? 'unknown' : 'by hand' }
            : {
                source: 'bank',
                lastRefreshedAt: latest(
                  linked.flatMap(({ collections }) =>
                    collections.map(({ seenAt }) => seenAt),
                  ),
                ),
                isUpdating: linked.every(entry =>
                  isReporting(entry, sources.connections),
                ),
              }),
          lastTransactionOn: lastChangedOn,
          ...(balance === null ? { balanceUnknown: true } : {}),
          ...(disagreement ? { differsFromBank: true } : {}),
        };
      }),
      connectionsNeedingAttention: await Promise.all(
        (sources.connections ?? [])
          .filter(({ health }) =>
            ['stale', 'action_needed'].includes(health.state),
          )
          .map(async ({ institution, health }, index) => ({
            bank: budget.privacy.hideAccounts
              ? `Bank ${index + 1}`
              : await budget.text(institution.name),
            state: health.state,
            lastSuccessAt: health.lastSuccessAt,
          })),
      ),
      transactionsWithoutCategory: toReview.length,
      overduePayments: schedules
        .waiting(today)
        .filter(({ state, flow }) => state === 'overdue' && flow === 'payment')
        .length,
      categoriesOverBudget: read.budget.overspent.length,
    },
  };
}
