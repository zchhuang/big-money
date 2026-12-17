import * as monthUtils from '@actual-app/core/shared/months';
import type { AlertEntity, AlertMoney } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import type { StatusTone } from '#components/banksync/connectionStatus';

import { formatMoney, formatOutflow } from './formatAlertMoney';

type BudgetAlert = Extract<AlertEntity, { type: 'budget.limit' }>;

type BudgetAlertText = {
  title: string;
  status: { label: string; tone: StatusTone };
  hint: string;
};

/** Where an alert about a budget opens it. */
export function budgetAlertPath({ id, payload: { categoryId } }: BudgetAlert) {
  const search = new URLSearchParams({
    ...(categoryId !== null && { category: categoryId }),
    alert: id,
  });
  return `/budget?${search}`;
}

/** What is left once the scheduled payments are made; below zero, over. */
function leftOf({ spent, limit, due }: BudgetAlert['payload']): AlertMoney {
  const minor = BigInt(limit.minor) - BigInt(spent.minor) - BigInt(due.minor);
  return { ...limit, minor: minor.toString() };
}

function endedHint(t: TFunction, { ended }: BudgetAlert['payload']) {
  switch (ended) {
    case 'month-over':
      return t('The month is over.');
    case 'turned-off':
      return t('Budget alerts were turned off.');
    default:
      return t('No longer close or over, by your settings.');
  }
}

/** A budget that is close to its limit, or over it, in plain words. */
export function describeBudgetAlert(
  t: TFunction,
  { state, payload }: BudgetAlert,
  language: string,
  today: string,
): BudgetAlertText {
  const { month, categoryName, spent, limit, due } = payload;
  const title =
    categoryName ??
    t('{{month}} as a whole', {
      month: new Date(`${month}-15T12:00:00`).toLocaleDateString(language, {
        month: 'long',
      }),
    });
  if (state === 'resolved') {
    return {
      title,
      status: { label: t('resolved'), tone: 'quiet' },
      hint: endedHint(t, payload),
    };
  }

  const left = leftOf(payload);
  const isOver = BigInt(left.minor) < 0n;
  const amount = formatOutflow(left, language);
  const figures = {
    spent: formatMoney(spent, language),
    limit: formatMoney(limit, language),
    due: formatMoney(due, language),
  };
  const said =
    BigInt(due.minor) > 0n
      ? t(
          '{{spent}} of {{limit}} spent, with {{due}} of scheduled payments to come.',
          figures,
        )
      : t('{{spent}} of {{limit}} spent.', figures);
  const days = Math.max(
    0,
    monthUtils.differenceInCalendarDays(
      monthUtils.lastDayOfMonth(month),
      today,
    ),
  );
  const rest =
    days === 0
      ? t('Last day of the month.')
      : t('{{count}} days left in the month.', {
          count: days,
          // Without it, a build with no translations says "1 days".
          defaultValue_one: '{{count}} day left in the month.',
        });
  return {
    title,
    status: isOver
      ? { label: t('! {{amount}} over', { amount }), tone: 'error' }
      : { label: t('{{amount}} left', { amount }), tone: 'attention' },
    hint: `${said} ${rest}`,
  };
}
