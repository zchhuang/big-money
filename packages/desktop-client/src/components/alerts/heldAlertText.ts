import type { AlertEntity } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import type { StatusTone } from '#components/banksync/connectionStatus';

type HeldAlert = Extract<AlertEntity, { type: 'held.attention' }>;

function where(t: TFunction, names: string[]) {
  switch (names.length) {
    case 0:
      return '';
    case 1:
      return `${t('In {{account}}.', { account: names[0] })} `;
    case 2:
      return `${t('In {{first}} and {{second}}.', { first: names[0], second: names[1] })} `;
    default:
      return `${t('In {{count}} accounts.', { count: names.length })} `;
  }
}

/** Changes bank sync holds back until the person settles them. */
export function describeHeldAlert(
  t: TFunction,
  { state, payload }: HeldAlert,
): {
  title: string;
  status: { label: string; tone: StatusTone };
  hint: string;
} {
  const title = t('Bank changes held back');
  if (state === 'resolved') {
    return {
      title,
      status: { label: t('resolved'), tone: 'quiet' },
      hint:
        payload.ended === 'turned-off'
          ? t('Alerts for held-back bank changes were turned off.')
          : t('Nothing is held back any more.'),
    };
  }
  return {
    title,
    status: {
      label: t('! {{count}} held back', { count: payload.count }),
      tone: 'attention',
    },
    hint: `${where(t, payload.accountNames)}${t(
      'Review says why each one is left out, and what lets it in. Until then a balance here can differ from the bank.',
    )}`,
  };
}
