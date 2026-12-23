import type { CSSProperties } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import { VALUATION_ROWS } from '@actual-app/core/shared/valuations';
import type { AccountEntity } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { accountPath } from '#components/portfolio/PortfolioLink';
import { financialQueries } from '#financial/queries';
import { useLocale } from '#hooks/useLocale';
import { useNavigate } from '#hooks/useNavigate';
import { useTransactionFigures } from '#hooks/useTransactionFigures';
import * as queries from '#queries';
import { changeColor } from '#util/moneyColor';

import { Figure } from './Figure';
import { changesByMonth } from './valueChangeMonths';

const MONTHS_SHOWN = 3;

type ValueChangesProps = {
  /** An account, or every account of a type. */
  accountIds: ReadonlyArray<AccountEntity['id']>;
  /** Lists the months as rows. Left out while they are listed. */
  onShowMonths?: () => void;
  /** Placement, such as margins: applied only when the strip shows. */
  style?: CSSProperties;
};

/**
 * How the value of investments moved, apart from the transactions: a move in
 * the market is no payment. Shows only for accounts that have one.
 */
export function ValueChanges({
  accountIds,
  onShowMonths,
  style,
}: ValueChangesProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const navigate = useNavigate();
  const { isNarrowWidth } = useResponsive();
  const { data: financialAccounts = [] } = useQuery(
    financialQueries.accounts(),
  );
  const figures = useTransactionFigures(
    queries.transactions(accountIds).filter(VALUATION_ROWS),
  );
  const months = changesByMonth(figures ?? []);
  if (months.length === 0) return null;

  const sources = financialAccounts.filter(
    ({ actualAccountId }) =>
      actualAccountId !== null && accountIds.includes(actualAccountId),
  );
  const portfolioPath =
    accountIds.length === 1 && sources.length === 1
      ? accountPath(sources[0].id)
      : '/portfolio';
  const first = months[months.length - 1].month;
  const total = months.reduce((sum, { change }) => sum + change, 0);
  const buttonSize = isNarrowWidth ? 'large' : 'small';

  return (
    <View
      role="group"
      aria-label={t('Market value changes')}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: `${spacing.xs}px ${spacing.lg}px`,
        padding: '8px 12px',
        borderRadius: 6,
        border: `1px solid ${theme.tableBorder}`,
        backgroundColor: theme.tableBackground,
        ...style,
      }}
    >
      <View style={{ flex: '1 1 260px', gap: spacing.xxs, minWidth: 0 }}>
        <View
          style={{
            ...styles.tnum,
            flexDirection: 'row',
            flexWrap: 'wrap',
            columnGap: spacing.lg,
            fontSize: 13,
            color: theme.pageTextSubdued,
          }}
        >
          <span style={{ color: theme.pageText }}>
            <Trans>Market value</Trans>
          </span>
          {months.slice(0, MONTHS_SHOWN).map(({ month, change }) => (
            <Figure
              key={month}
              label={monthUtils.format(month, 'MMM', locale)}
              value={change}
              color={changeColor(change)}
            />
          ))}
          {months.length > 1 && (
            <Figure
              label={t('since {{month}}', {
                month: monthUtils.format(first, 'MMM yyyy', locale),
              })}
              value={total}
              color={changeColor(total)}
            />
          )}
        </View>
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>
            Includes money added or taken out. Counted in the balance, not
            listed as transactions.
          </Trans>
        </span>
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        {onShowMonths && (
          <Button variant="bare" size={buttonSize} onPress={onShowMonths}>
            <Trans>See each month</Trans>
          </Button>
        )}
        <Button size={buttonSize} onPress={() => void navigate(portfolioPath)}>
          <Trans>Open in Portfolio</Trans>
        </Button>
      </View>
    </View>
  );
}
