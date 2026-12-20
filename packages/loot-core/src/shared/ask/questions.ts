import { WEALTH_RANGES } from '#shared/wealth/wealthModel';

import { openBudget } from './budget';
import type { AskBudget } from './budget';
import { checkup } from './checkup';
import { investments } from './investments';
import {
  MARKET_INTERVALS,
  MARKET_RANGES,
  marketHistory,
  marketSearch,
} from './market';
import { askError } from './models';
import type { Answer, Answered, AskPrivacy, AskSend } from './models';
import { budgetMonth } from './months';
import {
  spending,
  SPENDING_BY,
  TRANSACTION_SORTS,
  transactions,
} from './spending';
import { priceChanges, upcoming } from './upcoming';
import { netWorth, netWorthChange } from './wealth';

type Parameter = {
  description: string;
  /** The question cannot be answered without it. */
  required?: true;
} & (
  | { type: 'string'; pattern?: string; enum?: readonly string[] }
  | { type: 'boolean' }
  | { type: 'integer'; minimum: number; maximum: number }
);

export type Question = {
  name: string;
  title: string;
  description: string;
  parameters: Record<string, Parameter>;
  /** Only when the person lets single transactions out. */
  needsRows?: true;
  answer: (
    budget: AskBudget,
    // Checked against `parameters` first.
    args: Record<string, never>,
  ) => Promise<Answered>;
};

const day = (description: string): Parameter => ({
  type: 'string',
  pattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$',
  description: `${description} (YYYY-MM-DD)`,
});
const month = (description: string): Parameter => ({
  type: 'string',
  pattern: '^\\d{4}-(0[1-9]|1[0-2])$',
  description: `${description} (YYYY-MM)`,
});
const yes = (description: string): Parameter => ({
  type: 'boolean',
  description,
});
const name = (description: string): Parameter => ({
  type: 'string',
  description,
});
const count = (
  description: string,
  minimum: number,
  maximum: number,
): Parameter => ({ type: 'integer', minimum, maximum, description });

const rowFilter = {
  from: day('First day. Default: the first of the month of "to"'),
  to: day('Last day. Default: today'),
  category: name('Only this category or category group, by name'),
  payee: name('Only payees whose name contains this, such as one shop'),
  account: name('Only this account, by the name other answers give it'),
};

export const QUESTIONS: readonly Question[] = [
  {
    name: 'net_worth',
    title: 'Net worth',
    description:
      'What the person owns and owes: net worth now, by class (cash, investments, cards, loans), the change over a period, and each month end. Also for "what do I owe on cards and loans".',
    parameters: {
      range: {
        type: 'string',
        enum: WEALTH_RANGES,
        description: 'How far back. Default: 1Y',
      },
      accounts: yes('Also give each account with its balance'),
    },
    answer: netWorth,
  },
  {
    name: 'net_worth_change',
    title: 'Why net worth changed',
    description:
      'How net worth got from the start to the end of one month: the change in each class and the accounts behind it. Accounts added are kept apart from gains.',
    parameters: { month: month('Default: this month') },
    answer: netWorthChange,
  },
  {
    name: 'budget',
    title: 'Budget',
    description:
      'One month of the budget: spent against budgeted in total and by group, what is left, and the categories that are over.',
    parameters: {
      month: month('Default: this month'),
      months: count('Also the totals of this many months up to it', 1, 24),
      categories: yes('Also give each category'),
    },
    answer: budgetMonth,
  },
  {
    name: 'spending',
    title: 'Spending and income',
    description:
      'Money spent and received between two days, in total or divided by category, group, month, account or payee. Ask twice to compare two periods; compare a month under way with the same days of the one before.',
    parameters: {
      ...rowFilter,
      by: {
        type: 'string',
        enum: SPENDING_BY,
        description: 'Divide what was spent. Default: totals only',
      },
      monthly: yes('With "by": also give each item month by month'),
    },
    answer: spending,
  },
  {
    name: 'transactions',
    title: 'Single transactions',
    description:
      'Single payments, the largest or newest first. Use "spending" when a total answers the question.',
    parameters: {
      ...rowFilter,
      sort: {
        type: 'string',
        enum: TRANSACTION_SORTS,
        description: 'Default: largest',
      },
      limit: count('How many. Default: 10', 1, 50),
    },
    needsRows: true,
    answer: transactions,
  },
  {
    name: 'upcoming',
    title: 'Bills and income to come',
    description:
      'Scheduled payments that are late or still to come, and income expected, up to a day or the next payday.',
    parameters: {
      until: day('Last day. Default: the end of this month'),
      untilPayday: yes('Up to the next scheduled income instead'),
    },
    answer: upcoming,
  },
  {
    name: 'price_changes',
    title: 'Subscriptions that changed price',
    description:
      'Scheduled payments, such as subscriptions, whose last amount differs from the one before it.',
    parameters: {
      months: count('Changes in this many months. Default: 12', 1, 60),
    },
    answer: priceChanges,
  },
  {
    name: 'investments',
    title: 'Investments',
    description:
      'What the connected investment accounts are worth, the gain since the holdings were bought, and the value at each month end.',
    parameters: { holdings: yes('Also give the largest holdings') },
    answer: investments,
  },
  {
    name: 'market_history',
    title: 'Stock and fund prices',
    description:
      'Daily prices of any US stock, ETF or mutual fund already kept on the server, by ticker: closes over a period, the return (with and without dividends), the yearly rate, the largest fall and the highest and lowest close. Give several tickers to compare them over the same days, such as "VTI,FXAIX". Public prices, not the person\'s holdings.',
    parameters: {
      tickers: {
        type: 'string',
        pattern:
          '^ *[A-Za-z0-9^][A-Za-z0-9.^-]{0,11}( *, *[A-Za-z0-9^][A-Za-z0-9.^-]{0,11}){0,4} *$',
        description:
          'One to five tickers, comma-separated, such as FXAIX or VTI,FXAIX',
        required: true,
      },
      from: day('First day. Instead of "range"'),
      to: day('Last day. Default: the last stored day'),
      range: {
        type: 'string',
        enum: MARKET_RANGES,
        description:
          'How far back from the last stored day, without "from". Default: 5y',
      },
      interval: {
        type: 'string',
        enum: MARKET_INTERVALS,
        description: 'Closes listed by day, week or month. Default: monthly',
      },
    },
    answer: marketHistory,
  },
  {
    name: 'market_search',
    title: 'Find a ticker',
    description:
      'Stocks, ETFs and mutual funds kept on the server whose ticker or name matches, such as "Fidelity 500" or "VTI". For the ticker to give "market_history".',
    parameters: {
      query: { ...name('A ticker or words of the name'), required: true },
    },
    answer: marketSearch,
  },
  {
    name: 'checkup',
    title: 'What needs attention',
    description:
      'How fresh each account is, and what waits for the person: bank connections to repair, payments overdue, transactions with no category, categories over budget.',
    parameters: {},
    answer: checkup,
  },
];

/** The questions the person's choice leaves open. */
export function questionsFor({ rows }: Pick<AskPrivacy, 'rows'>) {
  return QUESTIONS.filter(({ needsRows }) => rows || !needsRows);
}

function checkArguments({ parameters }: Question, args: object) {
  for (const [key, rule] of Object.entries(parameters)) {
    if (rule.required && !Object.hasOwn(args, key)) {
      throw askError(`"${key}" is needed. ${rule.description}.`);
    }
  }
  for (const [key, value] of Object.entries(args)) {
    const rule = Object.hasOwn(parameters, key) ? parameters[key] : undefined;
    if (!rule) throw askError('There is no such option for this question.');
    const isRight =
      rule.type === 'integer'
        ? Number.isInteger(value) &&
          value >= rule.minimum &&
          value <= rule.maximum
        : typeof value === rule.type;
    const fits =
      rule.type !== 'string' ||
      ((rule.enum?.includes(value) ?? true) &&
        value.length <= 100 &&
        value.trim() !== '' &&
        (rule.pattern === undefined || new RegExp(rule.pattern).test(value)));
    if (!isRight || !fits) {
      const allowed =
        rule.type === 'string' && rule.enum
          ? ` One of: ${rule.enum.join(', ')}.`
          : rule.type === 'integer'
            ? ` From ${rule.minimum} to ${rule.maximum}.`
            : '';
      throw askError(`"${key}" is not valid. ${rule.description}.${allowed}`);
    }
  }
}

/** Answers one question from the open budget. Reads only. */
export async function ask(
  send: AskSend,
  {
    question: wanted,
    args = {},
    privacy,
    syncedAt = null,
    today,
  }: {
    question: string;
    args?: object;
    privacy: AskPrivacy;
    syncedAt?: string | null;
    today?: string;
  },
): Promise<Answer> {
  const question = questionsFor(privacy).find(({ name }) => name === wanted);
  if (!question) throw askError('There is no such question.');
  checkArguments(question, args);
  const budget = openBudget(send, { privacy, syncedAt, today });
  const answered = await question.answer(budget, args as Record<string, never>);
  const [currency, freshness] = await Promise.all([
    budget.currency(),
    budget.freshness(),
  ]);
  return {
    today: budget.today,
    period: answered.period,
    currency: currency.name,
    freshness,
    leftOut: answered.leftOut,
    data: answered.data,
  };
}
