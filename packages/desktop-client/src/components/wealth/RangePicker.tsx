import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { WealthRange } from '@actual-app/core/shared/wealth/wealthModel';

/**
 * Wealth's ranges, the portfolio's year to date and five years, and a
 * price's day and five sessions.
 */
type ChartRange = WealthRange | 'YTD' | '5Y' | '1D' | '5D';

type RangePickerProps<Range extends ChartRange> = {
  ranges: readonly Range[];
  range: Range;
  onChange: (range: Range) => void;
  /** Names `All` "Max", as for a price that goes back before any read. */
  isAllMax?: boolean;
};

export function RangePicker<Range extends ChartRange>({
  ranges,
  range,
  onChange,
  isAllMax = false,
}: RangePickerProps<Range>) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labels: Record<ChartRange, string> = {
    '1D': t('1D'),
    '5D': t('5D'),
    '1W': t('1W'),
    '1M': t('1M'),
    '3M': t('3M'),
    '6M': t('6M'),
    YTD: t('YTD'),
    '1Y': t('1Y'),
    '5Y': t('5Y'),
    All: isAllMax ? t('Max') : t('All'),
  };
  return (
    <View
      role="group"
      aria-label={t('Chart range')}
      style={{ flexDirection: 'row', gap: 2 }}
    >
      {ranges.map(entry => {
        const isSelected = entry === range;
        return (
          <Button
            key={entry}
            variant="bare"
            aria-pressed={isSelected}
            onPress={() => onChange(entry)}
            style={{
              flex: isNarrowWidth ? 1 : undefined,
              minHeight: isNarrowWidth ? 40 : undefined,
              // Nine ranges fit a 375px phone.
              minWidth: isNarrowWidth ? 0 : undefined,
              padding: isNarrowWidth ? '4px 0' : '4px 8px',
              borderRadius: 0,
              color: isSelected ? theme.pageText : theme.pageTextSubdued,
              fontWeight: isSelected ? 600 : 400,
              boxShadow: isSelected ? `inset 0 -2px 0 ${theme.brand}` : 'none',
            }}
          >
            {labels[entry]}
          </Button>
        );
      })}
    </View>
  );
}
