import { Trans, useTranslation } from 'react-i18next';

import type { MonthLine } from '@actual-app/core/shared/budget-month-line';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';

/** The month in one line: on track, tight, over, or what is left. */
export function MonthVerdict({ line }: { line: MonthLine }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { status, left, perDay, when, due } = line;
  const hasBills = due.count > 0;

  if (status === 'noBudget') {
    return t('No budget for {{month}}', {
      month: monthUtils.format(line.month, 'MMMM', locale),
    });
  }
  if (when === 'past') {
    return status === 'over' ? (
      <Trans>
        Ended <Amount value={-left} /> over budget
      </Trans>
    ) : (
      <Trans>
        Ended <Amount value={left} /> under budget
      </Trans>
    );
  }
  if (status === 'over') {
    return hasBills ? (
      <Trans>
        Over by <Amount value={-left} /> once the bills are paid
      </Trans>
    ) : (
      <Trans>
        Over by <Amount value={-left} />
      </Trans>
    );
  }
  if (status === 'tight') {
    return hasBills ? (
      <Trans>
        Tight: <Amount value={perDay ?? 0} /> a day after bills
      </Trans>
    ) : (
      <Trans>
        Tight: <Amount value={perDay ?? 0} /> a day
      </Trans>
    );
  }
  if (status === 'onTrack' && when === 'current') {
    return hasBills ? (
      <Trans>
        On track: <Amount value={left} /> left after bills
      </Trans>
    ) : (
      <Trans>
        On track: <Amount value={left} /> left
      </Trans>
    );
  }
  return hasBills ? (
    <Trans>
      <Amount value={left} /> left after bills
    </Trans>
  ) : (
    <Trans>
      <Amount value={left} /> left
    </Trans>
  );
}
