import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type OptionTabsProps<Value extends string> = {
  /** Names the set, for assistive technology. */
  label: string;
  options: ReadonlyArray<{ value: Value; label: string }>;
  value: Value;
  onChange: (value: Value) => void;
};

/** One choice of a few, each shown; looks as the chart's range does. */
export function OptionTabs<Value extends string>({
  label,
  options,
  value,
  onChange,
}: OptionTabsProps<Value>) {
  const { isNarrowWidth } = useResponsive();
  return (
    <View role="group" aria-label={label} style={{ flexDirection: 'row' }}>
      {options.map(option => {
        const isSelected = option.value === value;
        return (
          <Button
            key={option.value}
            variant="bare"
            aria-pressed={isSelected}
            onPress={() => onChange(option.value)}
            style={{
              flex: isNarrowWidth ? 1 : undefined,
              minHeight: isNarrowWidth ? 44 : undefined,
              padding: '4px 8px',
              borderRadius: 0,
              color: isSelected ? theme.pageText : theme.pageTextSubdued,
              fontWeight: isSelected ? 600 : 400,
              boxShadow: isSelected ? `inset 0 -2px 0 ${theme.brand}` : 'none',
            }}
          >
            {option.label}
          </Button>
        );
      })}
    </View>
  );
}
