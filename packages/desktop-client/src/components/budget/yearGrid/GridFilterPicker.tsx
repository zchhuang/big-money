import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { GRID_FILTERS } from './gridFilter';
import type { GridFilter } from './gridFilter';

type GridFilterPickerProps = {
  value: GridFilter;
  /** How many rows each filter keeps. */
  counts: Record<GridFilter, number>;
  onChange: (filter: GridFilter) => void;
};

/** Narrows the grid to the categories that need a look. */
export function GridFilterPicker({
  value,
  counts,
  onChange,
}: GridFilterPickerProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const names: Record<GridFilter, string> = {
    all: t('All'),
    over: t('Over most months'),
    rising: t('Rising'),
    unused: t('Mostly unused'),
    lumpy: t('Lumpy'),
  };
  return (
    <View
      role="group"
      aria-label={t('Show categories')}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, fontSize: 13 }}
    >
      {GRID_FILTERS.map(filter => {
        const isPressed = value === filter;
        return (
          <Button
            key={filter}
            variant="bare"
            aria-pressed={isPressed}
            onPress={() => onChange(filter)}
            style={{
              minHeight: isNarrowWidth ? styles.mobileMinHeight : 28,
              padding: '3px 9px',
              border: `1px solid ${isPressed ? theme.pageTextSubdued : 'transparent'}`,
              borderRadius: 6,
              color: isPressed ? theme.pageText : theme.pageTextSubdued,
              fontWeight: isPressed ? 600 : 400,
            }}
          >
            {names[filter]}
            {filter !== 'all' && (
              <span style={{ ...styles.tnum, marginLeft: 5 }}>
                {counts[filter]}
              </span>
            )}
          </Button>
        );
      })}
    </View>
  );
}
