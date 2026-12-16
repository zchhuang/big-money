import { useTranslation } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';

import type { ContextMenuItem } from '#contextmenu/types';

import type { CompletedRow, ExpectedRow } from './expectedRows';
import { useScheduleActions } from './useScheduleActions';
import type { ScheduleText } from './useScheduleText';

/**
 * Posting and skipping the date a row shows. Only the first date owed can be;
 * what cannot be done is not offered, and a line says why, where a tooltip
 * would not reach a finger or a screen reader.
 */
export function useDateActions(
  row: CompletedRow | ExpectedRow,
  text: ScheduleText,
): ContextMenuItem[] {
  const { t } = useTranslation();
  const { post, postToday, skip } = useScheduleActions(row.schedule);
  const reason = (name: string, why: string): ContextMenuItem => ({
    name,
    text: why,
    disabled: true,
  });

  if (!('group' in row) || row.date == null) {
    return [];
  }
  if (row.group === 'paid') {
    return [reason('paid', t('Already paid'))];
  }
  if (row.group === 'unmatched' || row.group === 'earlier') {
    return [reason('passed', t('The app moved past this date'))];
  }
  if (row.owed == null) {
    return [];
  }
  const { date, canPost, canPostToday, canSkip } = row.owed;
  const day = text.day(date);
  if (!row.isNext) {
    return [reason('waiting', t('Post or skip {{day}} first', { day }))];
  }
  const isToday = date === monthUtils.currentDay();
  const postItems: ContextMenuItem[] =
    row.schedule._account == null
      ? [reason('no-account', t('Choose an account to post it'))]
      : [
          canPost
            ? {
                name: 'post-transaction',
                text: t('Post transaction for {{day}}', { day }),
                onClick: () => void post(date),
                hidden: isToday,
              }
            : reason(
                'cannot-post',
                t('A payment on {{day}} would count for another date', { day }),
              ),
          canPostToday
            ? {
                name: 'post-transaction-today',
                text: t('Post transaction today'),
                onClick: () => void postToday(date),
              }
            : reason(
                'cannot-post-today',
                t('A payment today would not count for {{day}}', { day }),
              ),
        ];
  return [
    ...postItems,
    canSkip
      ? {
          name: 'skip',
          text: t('Skip {{day}}', { day }),
          onClick: () => void skip(date),
        }
      : reason('cannot-skip', t('No later date to skip to')),
  ];
}
