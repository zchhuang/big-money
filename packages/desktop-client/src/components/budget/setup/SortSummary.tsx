import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { SortItem } from '@actual-app/core/shared/suggested-budget/models';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';

import {
  getChosenYearly,
  getPaymentsToMove,
  getYearlyShare,
} from './setupModel';
import type { Choices } from './setupModel';
import { SetupPanel } from './SetupPanel';
import { SummaryList } from './SummaryList';
import { useKindLabels } from './useKindLabels';

type SortSummaryProps = {
  items: readonly SortItem[];
  choices: Choices;
  unit: number;
};

const heading = { margin: 0, fontSize: 15, fontWeight: 600 } as const;
const note = {
  margin: '6px 0 0',
  fontSize: 13,
  lineHeight: 1.45,
  color: theme.pageTextSubdued,
} as const;

/** What the choices so far put outside the month, and what becomes yearly. */
export function SortSummary({ items, choices, unit }: SortSummaryProps) {
  const { t } = useTranslation();
  const labels = useKindLabels();
  const outside = getPaymentsToMove(items, choices);
  const yearly = getChosenYearly(items, choices);
  const nameOf = (item: SortItem) => item.payeeName || t('No payee');
  return (
    <SetupPanel label={t('What your choices do')} style={{ padding: 14 }}>
      <h3 style={heading}>
        <Trans>Outside the month</Trans>
      </h3>
      <SummaryList
        empty={<Trans>Nothing yet</Trans>}
        rows={outside.map(item => ({
          key: item.transactionId,
          name: (
            <>
              {nameOf(item)}
              <br />
              <span style={{ fontSize: 13, color: theme.pageTextSubdued }}>
                {labels[choices[item.transactionId]]}
              </span>
            </>
          ),
          figure: <WholeAmount value={item.amount} />,
        }))}
      />
      <p style={note}>
        <Trans>The budget does not count these; the one-offs tally does.</Trans>
      </p>
      <h3 style={{ ...heading, marginTop: 16 }}>
        <Trans>Every year</Trans>
      </h3>
      <SummaryList
        empty={<Trans>Nothing yet</Trans>}
        rows={yearly.map(item => ({
          key: item.transactionId,
          name: nameOf(item),
          figure: (
            <Trans>
              <WholeAmount
                value={getYearlyShare(
                  { amount: item.amount, everyMonths: 12 },
                  unit,
                )}
              />{' '}
              a month
            </Trans>
          ),
        }))}
      />
      <p style={note}>
        <Trans>
          Each payment becomes a yearly schedule, so it shows in Still due.
        </Trans>
      </p>
    </SetupPanel>
  );
}
