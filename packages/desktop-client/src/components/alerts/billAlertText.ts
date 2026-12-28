import type { AlertEntity } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import type { StatusTone } from '#components/banksync/connectionStatus';

import { formatMoney } from './formatAlertMoney';

type BillAlert = Extract<AlertEntity, { type: 'bill.attention' }>;

function endedHint(t: TFunction, { ended, reason }: BillAlert['payload']) {
  if (ended === 'turned-off') return t('Bill alerts were turned off.');
  return reason === 'low'
    ? t('No longer short: it was paid, or the account covers it.')
    : t('No longer overdue.');
}

/** A bill the account looks too low for, or one that is overdue. */
export function describeBillAlert(
  t: TFunction,
  { state, payload }: BillAlert,
  language: string,
): {
  title: string;
  status: { label: string; tone: StatusTone };
  hint: string;
} {
  const { name, reason, amount, isAbout, accountName, short } = payload;
  if (state === 'resolved') {
    return {
      title: name,
      status: { label: t('resolved'), tone: 'quiet' },
      hint: endedHint(t, payload),
    };
  }
  const date = new Date(`${payload.date}T12:00:00`).toLocaleDateString(
    language,
    { month: 'short', day: 'numeric' },
  );
  const sum = amount && formatMoney(amount, language);
  if (reason === 'overdue') {
    return {
      title: name,
      status: { label: `! ${t('overdue')}`, tone: 'error' },
      hint: !sum
        ? t('It was due {{date}}, and no payment has shown up.', { date })
        : isAbout
          ? t(
              'About {{amount}} was due {{date}}, and no payment has shown up.',
              { amount: sum, date },
            )
          : t('{{amount}} was due {{date}}, and no payment has shown up.', {
              amount: sum,
              date,
            }),
    };
  }
  const due = !sum
    ? t('Due {{date}}.', { date })
    : isAbout
      ? t('About {{amount}} is due {{date}}.', { amount: sum, date })
      : t('{{amount}} is due {{date}}.', { amount: sum, date });
  return {
    title: name,
    status: {
      label: short
        ? t('! {{amount}} short', { amount: formatMoney(short, language) })
        : `! ${t('short')}`,
      tone: 'attention',
    },
    hint: `${due} ${t(
      '{{account}} looks too low, counting what is scheduled before it.',
      { account: accountName ?? t('The account') },
    )}`,
  };
}
