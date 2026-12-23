import * as monthUtils from '#shared/months';
import { countUnmapped } from '#shared/wealth/buildAccounts';
import { balanceOn } from '#shared/wealth/composition';
import { buildMovement, movementBounds } from '#shared/wealth/movement';
import {
  addUp,
  ASSET_CLASSES,
  coversRange,
  earliestDay,
  holdsLatestOnly,
  LIABILITY_CLASSES,
  rangeStart,
  summarizeClasses,
  summarizeTotal,
} from '#shared/wealth/wealthModel';
import type {
  Total,
  WealthAccount,
  WealthRange,
} from '#shared/wealth/wealthModel';

import type { AskBudget } from './budget';
import { askError } from './models';
import type { Answered, Money } from './models';

const CLASS_NAMES = {
  cash: 'Cash',
  investment: 'Investments',
  property: 'Property',
  other: 'Other assets',
  card: 'Credit cards',
  loan: 'Loans',
} as const;

/** What a total of these accounts leaves out: the app's notes, in short. */
async function wealthGaps(
  budget: AskBudget,
  accounts: readonly WealthAccount[],
): Promise<string[]> {
  const [labels, sources] = await Promise.all([
    budget.labels(),
    budget.sources(),
  ]);
  const names = (list: readonly WealthAccount[]) =>
    list.map(({ id }) => labels.get(id)).join(', ');
  const notes: string[] = [];
  const add = (list: readonly WealthAccount[], note: string) => {
    if (list.length > 0) notes.push(`${names(list)}: ${note}`);
  };
  add(
    accounts.filter(({ balance, closed }) => balance === null && !closed),
    'balance unknown, not counted.',
  );
  add(
    accounts.filter(({ isPartial }) => isPartial),
    'some holdings have no price, so the value is partial.',
  );
  add(
    accounts.filter(({ knownFrom }) => knownFrom !== null),
    'counted from the last bank reading; what it held before is unknown.',
  );
  add(
    accounts.filter(holdsLatestOnly),
    'past balances unknown, so its changes are left out.',
  );
  add(
    accounts.filter(({ maybeSameAs }) => maybeSameAs.length > 0),
    'may be the same bank account twice; all are counted.',
  );
  add(
    accounts.filter(({ disagreement }) => disagreement !== null),
    'the budget and the bank give different balances.',
  );
  const unmapped = countUnmapped(sources);
  if (unmapped > 0) {
    notes.push(
      `${unmapped} connected bank account(s) are not in this budget, so not counted.`,
    );
  }
  if (sources.failures.length > 0) {
    notes.push('The server could not give all bank data; figures may differ.');
  }
  return notes;
}

type Figure = { amount: Money; accountsUnknown?: number };

async function figures(budget: AskBudget) {
  const { money } = await budget.currency();
  return {
    money,
    figure: ({ value, unknown }: Total): Figure => ({
      amount: money(value),
      ...(unknown > 0 ? { accountsUnknown: unknown } : {}),
    }),
  };
}

/** What is owned and owed, how it changed, and each month's end. */
export async function netWorth(
  budget: AskBudget,
  { range = '1Y', accounts: listed = false } = {} as {
    range?: WealthRange;
    accounts?: boolean;
  },
): Promise<Answered> {
  const { today } = budget;
  const [accounts, labels, { money, figure }] = await Promise.all([
    budget.wealth(),
    budget.labels(),
    figures(budget),
  ]);
  const first = earliestDay(accounts);
  const from = rangeStart(range, today, first);
  const total = summarizeTotal(accounts, from, today);
  const sum = (classes: typeof ASSET_CLASSES | typeof LIABILITY_CLASSES) =>
    addUp(
      accounts
        .filter(entry => classes.some(name => name === entry.class))
        .map(({ balance }) => balance),
    );
  const classes = summarizeClasses(
    accounts,
    [...ASSET_CLASSES, ...LIABILITY_CLASSES],
    from,
    today,
  );
  const known = accounts.filter(({ balance }) => balance !== null);
  const months = monthUtils.rangeInclusive(
    monthUtils.getMonth(from),
    monthUtils.getMonth(today),
  );

  const leftOut = await wealthGaps(budget, accounts);
  if (range !== 'All' && !coversRange(range, today, first)) {
    leftOut.push(`The budget's history starts on ${first ?? today}.`);
  }
  return {
    period: { from, to: today },
    leftOut,
    data: {
      netWorth: figure(total.balance),
      assets: figure(sum(ASSET_CLASSES)),
      owed: figure(sum(LIABILITY_CLASSES)),
      changeInPeriod: figure(total.change),
      byClass: classes.map(entry => ({
        class: CLASS_NAMES[entry.class],
        balance: figure(entry.balance),
        changeInPeriod: figure(entry.change),
        ...(listed
          ? {
              accounts: entry.accounts.map(account => ({
                name: labels.get(account.id),
                balance: money(account.balance),
                lastChangedOn: account.lastChangedOn,
              })),
            }
          : {}),
      })),
      monthEnds: months.map(month => {
        const last = monthUtils.lastDayOfMonth(month);
        const date = last > today ? today : last;
        const notYet = known.filter(
          ({ openedOn }) => openedOn !== null && openedOn > date,
        ).length;
        return {
          date,
          netWorth: money(
            known.reduce((sum, entry) => sum + balanceOn(entry, date), 0),
          ),
          ...(notYet > 0 ? { accountsNotAddedYet: notYet } : {}),
        };
      }),
    },
  };
}

/** Why net worth moved in one month: each class, and what was only added. */
export async function netWorthChange(
  budget: AskBudget,
  { month = monthUtils.getMonth(budget.today) }: { month?: string } = {},
): Promise<Answered> {
  const { today } = budget;
  const accounts = await budget.wealth();
  const bounds = movementBounds(accounts, today);
  if (month < bounds.start || month > bounds.end) {
    throw askError(
      `There are figures from ${bounds.start} to ${bounds.end}, not for ${month}.`,
    );
  }
  const [labels, { money, figure }] = await Promise.all([
    budget.labels(),
    figures(budget),
  ]);
  const movement = buildMovement(accounts, month, today);
  const leftOut = await wealthGaps(budget, accounts);
  if (movement.isStartUnknown) {
    leftOut.push('An account had an unknown balance when the month began.');
  }
  if (month === monthUtils.getMonth(today)) {
    leftOut.push('The month is not over.');
  }
  return {
    period: { from: monthUtils.firstDayOfMonth(month), to: movement.to },
    leftOut,
    data: {
      start: money(movement.start),
      end: money(movement.end),
      change: figure(movement.change),
      byClass: movement.steps.map(step => ({
        class: CLASS_NAMES[step.class],
        start: figure(step.start),
        change: figure(step.change),
        end: figure(step.end),
        accounts: step.accounts.slice(0, 5).map(({ account, change }) => ({
          name: labels.get(account.id),
          change: figure(change),
        })),
      })),
      // Moved the total, and nobody gained or lost by it.
      accountsAdded: money(movement.added.value),
      unexplained: money(movement.unexplained.value),
    },
  };
}
