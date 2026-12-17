import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { DayFigures } from '@actual-app/core/server/transactions/figures';

import { changeColor } from '#util/moneyColor';

import { Figure } from './Figure';
import { addUpDays } from './transactionFigures';

/**
 * What the transactions the page lists add up to, all of them and not only
 * those loaded. The kinds that are neither in nor out show only when present.
 */
export function FiguresLine({ figures }: { figures?: DayFigures[] }) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const total = figures && addUpDays(figures);
  const has = (key: 'transfers' | 'starting' | 'revalued') =>
    figures?.some(day => day[key] !== 0);

  return (
    <View
      role="group"
      aria-label={t('Totals of these transactions')}
      data-testid="transaction-figures"
      style={{
        flexGrow: 1,
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: isNarrowWidth ? 'flex-start' : 'flex-end',
        columnGap: spacing.lg,
        minHeight: 18,
        marginTop: spacing.sm,
        fontSize: 13,
        color: theme.pageTextSubdued,
      }}
    >
      {total && (
        <>
          <span>
            {total.count === 1
              ? t('1 transaction')
              : t('{{count}} transactions', { count: total.count })}
          </span>
          <Figure
            label={t('out')}
            value={total.out}
            color={changeColor(total.out)}
          />
          <Figure
            label={t('in')}
            value={total.in}
            color={changeColor(total.in)}
          />
          {has('transfers') && (
            <Figure label={t('transfers')} value={total.transfers} />
          )}
          {has('starting') && (
            <Figure label={t('starting balances')} value={total.starting} />
          )}
          {has('revalued') && (
            <Figure label={t('value changes')} value={total.revalued} />
          )}
        </>
      )}
    </View>
  );
}
