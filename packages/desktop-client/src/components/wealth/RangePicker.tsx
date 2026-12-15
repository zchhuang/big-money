import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { WEALTH_RANGES } from './wealthModel';
import type { WealthRange } from './wealthModel';

type RangePickerProps = {
  range: WealthRange;
  onChange: (range: WealthRange) => void;
};

export function RangePicker({ range, onChange }: RangePickerProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labels: Record<WealthRange, string> = {
    '1M': t('1M'),
    '3M': t('3M'),
    '1Y': t('1Y'),
    All: t('All'),
  };
  return (
    <View
      role="group"
      aria-label={t('Chart range')}
      style={{ flexDirection: 'row', gap: 2 }}
    >
      {WEALTH_RANGES.map(entry => {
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
              padding: '4px 8px',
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
