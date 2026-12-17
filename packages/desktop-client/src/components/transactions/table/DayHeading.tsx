import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { DayFigures } from '@actual-app/core/server/transactions/figures';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useLocale } from '#hooks/useLocale';
import { formatSignedAmount } from '#util/formatSignedAmount';
import { changeColor } from '#util/moneyColor';

import { dayLabel } from './dayLabel';

type DayHeadingProps = {
  date: string;
  height: number;
  /** Everything of the day that the page matches; undefined until known. */
  figures: DayFigures | undefined;
  /** The space right of the amounts, to end the totals under them. */
  insetRight: number;
  insetLeft?: number;
};

/** The line over a day's transactions, with what went out and came in. */
export function DayHeading({
  date,
  height,
  figures,
  insetRight,
  insetLeft = spacing.md,
}: DayHeadingProps) {
  const { t } = useTranslation();
  const locale = useLocale();

  return (
    <View
      role="heading"
      aria-level={2}
      data-testid="day-heading"
      style={{
        height,
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        padding: `0 ${insetRight}px ${spacing.sm}px ${insetLeft}px`,
        backgroundColor: theme.pageBackground,
        fontSize: 13,
      }}
    >
      <span style={{ fontWeight: 600, color: theme.pageText }}>
        {dayLabel(t, date, locale)}
      </span>
      <PrivacyFilter>
        <FinancialText
          style={{
            display: 'inline-flex',
            gap: spacing.sm,
            color: theme.pageTextSubdued,
          }}
        >
          {!!figures?.out && (
            <span style={{ color: changeColor(figures.out) }}>
              {formatSignedAmount(figures.out)}
            </span>
          )}
          {!!figures?.in && (
            <span style={{ color: changeColor(figures.in) }}>
              {formatSignedAmount(figures.in)}
            </span>
          )}
        </FinancialText>
      </PrivacyFilter>
    </View>
  );
}
