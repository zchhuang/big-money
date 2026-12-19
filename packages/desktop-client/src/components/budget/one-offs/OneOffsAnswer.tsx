import { Trans } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { OneOffsTally } from '@actual-app/core/shared/one-offs';

import { Amount } from '#components/budget/overTime/Amount';

/** The year's total, and how much of it was spent or moved. */
export function OneOffsAnswer({ tally }: { tally: OneOffsTally }) {
  const { isNarrowWidth } = useResponsive();
  const { year, total, spent, moved } = tally;
  return (
    <View style={{ gap: 6 }}>
      <p
        data-testid="one-offs-answer"
        style={{
          margin: 0,
          fontSize: isNarrowWidth ? 24 : 30,
          fontWeight: 600,
          letterSpacing: '-0.03em',
          lineHeight: 1.15,
        }}
      >
        <Trans>
          Outside the month in {{ year }}: <Amount value={total} />
        </Trans>
      </p>
      <p
        style={{
          margin: 0,
          maxWidth: '70ch',
          fontSize: 14,
          color: theme.pageTextSubdued,
        }}
      >
        {moved === 0 ? (
          <Trans>
            Spending the monthly budget does not count, by category and month.
            All of it was spent.
          </Trans>
        ) : spent === 0 ? (
          <Trans>
            Spending the monthly budget does not count, by category and month.
            All of it was moved to your own accounts.
          </Trans>
        ) : (
          <Trans>
            Spending the monthly budget does not count, by category and month.{' '}
            <Amount value={spent} /> was spent; <Amount value={moved} /> was
            moved to your own accounts.
          </Trans>
        )}
      </p>
    </View>
  );
}
