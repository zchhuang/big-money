import { Trans } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';
import type { SortReason } from '@actual-app/core/shared/suggested-budget/models';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';
import { useLocale } from '#hooks/useLocale';

type SortReasonTextProps = { reason: SortReason; category: string };

/** Why setup asks about a payment, as a fact. */
export function SortReasonText({ reason, category }: SortReasonTextProps) {
  const locale = useLocale();
  switch (reason.type) {
    case 'offBudgetTransfer':
      return <Trans>The other side is an off-budget account</Trans>;
    case 'onlyPaymentInCategory':
      return (
        <Trans>
          The only payment in {{ category }} in {{ months: reason.months }}{' '}
          months
        </Trans>
      );
    case 'aYearApart':
      return (
        <Trans>
          Also paid on{' '}
          {{
            date: monthUtils.format(
              reason.previousDate,
              'MMMM d, yyyy',
              locale,
            ),
          }}
          , a year before
        </Trans>
      );
    case 'farAboveUsual':
      return reason.times == null ? (
        <Trans>Most {{ category }} months have nothing</Trans>
      ) : (
        <Trans>
          {{ times: reason.times }}× a usual {{ category }} month
        </Trans>
      );
    case 'seasonalMonth':
    default:
      return (
        <Trans>
          Many purchases in one month; other months are about{' '}
          <WholeAmount value={reason.usual} />
        </Trans>
      );
  }
}
