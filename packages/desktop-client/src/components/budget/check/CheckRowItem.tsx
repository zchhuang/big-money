import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  CheckRow,
  SuggestionBasis,
} from '@actual-app/core/shared/budget-check';
import type { GridFlag } from '@actual-app/core/shared/budget-year-grid';

import { GridFigure } from '#components/budget/yearGrid/GridFigure';
import { Link } from '#components/common/Link';
import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';

import { YearBars } from './YearBars';

export const CHECK_COLUMNS =
  '160px 150px 72px 72px 72px 64px minmax(0, 1fr) 120px';

type CheckRowItemProps = {
  kind: GridFlag;
  row: CheckRow;
  isSetting: boolean;
  onSet: (row: CheckRow) => void;
};

/** One budget that does not match how it is spent, and what to do. */
export function CheckRowItem({
  kind,
  row,
  isSetting,
  onSet,
}: CheckRowItemProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const { stats } = row;
  const isOver = kind === 'over';
  const action =
    row.suggested !== null ? (
      <Button
        isDisabled={isSetting}
        aria-label={t('Budget {{amount}} for {{name}}', {
          amount: withMinus(format(row.suggested, 'financial')),
          name: row.name,
        })}
        onPress={() => onSet(row)}
        style={{
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        }}
      >
        <Trans>Set</Trans>&nbsp;
        <GridFigure value={row.suggested} />
      </Button>
    ) : kind === 'lumpy' ? (
      <Link variant="internal" to="/budget/one-offs">
        <Trans>Review one-offs</Trans>
      </Link>
    ) : null;
  const isNeverSpent = row.suggested === 0;
  const basisText: Record<SuggestionBasis, string> = {
    usual: t('A usual month, plus 10%'),
    lastThree: t('The last 3 months, plus 10%'),
    average: t('The average month, plus 10%'),
  };
  const reason =
    row.suggested === null
      ? kind === 'lumpy'
        ? t('Keep the large months outside the month')
        : ''
      : isNeverSpent
        ? t('Nothing spent. Keep it if you are saving up.')
        : basisText[row.basis];
  const overText = t('{{count}} of {{total}}', {
    count: stats.overCount,
    total: stats.counted,
  });

  if (isNarrowWidth) {
    return (
      <View
        style={{
          padding: '8px 12px 10px',
          borderTop: `1px solid ${theme.tableBorder}`,
          gap: 6,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span style={{ overflowWrap: 'anywhere' }}>{row.name}</span>
          {action}
        </View>
        <YearBars months={row.months} budget={row.budget} />
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          <span>
            <Trans>
              budget <GridFigure value={row.budget} /> · usual{' '}
              <GridFigure value={stats.usual ?? 0} />
            </Trans>
          </span>
          <span
            style={isOver ? { color: theme.budgetNumberNegative } : undefined}
          >
            {t('over {{count}} of {{total}}', {
              count: stats.overCount,
              total: stats.counted,
            })}
          </span>
        </View>
        {isNeverSpent && (
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {reason}
          </span>
        )}
      </View>
    );
  }

  return (
    <div
      role="row"
      style={{
        display: 'grid',
        gridTemplateColumns: CHECK_COLUMNS,
        columnGap: 12,
        alignItems: 'center',
        minHeight: 44,
        padding: '4px 16px',
        borderTop: `1px solid ${theme.tableBorder}`,
        fontSize: 13,
        ...styles.tnum,
      }}
    >
      <span role="rowheader">
        {row.name}
        <br />
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {row.groupName}
        </span>
      </span>
      <span role="cell">
        <YearBars months={row.months} budget={row.budget} />
      </span>
      <span role="cell" style={{ textAlign: 'right' }}>
        <GridFigure value={row.budget} />
      </span>
      <span role="cell" style={{ textAlign: 'right' }}>
        <GridFigure value={stats.usual ?? 0} />
      </span>
      <span role="cell" style={{ textAlign: 'right' }}>
        <GridFigure value={stats.lastThree ?? 0} />
      </span>
      <span
        role="cell"
        style={{
          textAlign: 'right',
          color: isOver ? theme.budgetNumberNegative : undefined,
        }}
      >
        {overText}
      </span>
      <span role="cell" style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {reason}
      </span>
      <span role="cell" style={{ textAlign: 'right' }}>
        {action}
      </span>
    </div>
  );
}
