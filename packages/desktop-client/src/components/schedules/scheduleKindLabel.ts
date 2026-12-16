import type { ScheduleKind } from '@actual-app/core/shared/schedule-kind';
import type { TFunction } from 'i18next';

export function getScheduleKindLabel(t: TFunction, kind: ScheduleKind) {
  switch (kind) {
    case 'bill':
      return t('Bill');
    case 'subscription':
      return t('Subscription');
    case 'loan':
      return t('Loan payment');
    case 'transfer':
      return t('Transfer');
    case 'income':
      return t('Income');
    default:
      kind satisfies never;
      throw new Error('Unknown schedule kind');
  }
}
