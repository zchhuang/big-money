import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { WINDOWS } from './setupModel';

type WindowPickerProps = {
  value: number;
  /** The full months there are; a longer window is offered only once seen. */
  fullMonths: number;
  onChange: (window: number) => void;
};

/** How many of the last full months a usual month is worked out from (D4). */
export function WindowPicker({
  value,
  fullMonths,
  onChange,
}: WindowPickerProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
        fontSize: 13,
      }}
    >
      <span id="setup-window-label" style={{ color: theme.pageTextSubdued }}>
        <Trans>A usual month from the last</Trans>
      </span>
      <View
        role="group"
        aria-labelledby="setup-window-label"
        style={{ flexDirection: 'row', gap: 4 }}
      >
        {WINDOWS.map(size => {
          const isPressed = value === size;
          return (
            <Button
              key={size}
              variant="bare"
              aria-pressed={isPressed}
              aria-label={t('{{count}} months', { count: size })}
              isDisabled={size > fullMonths && !isPressed}
              onPress={() => onChange(size)}
              style={{
                minWidth: isNarrowWidth ? styles.mobileMinHeight : 40,
                minHeight: isNarrowWidth ? styles.mobileMinHeight : 30,
                padding: '4px 10px',
                border: `1px solid ${isPressed ? theme.pageText : theme.tableBorder}`,
                borderRadius: 6,
                fontWeight: isPressed ? 600 : 400,
                color: isPressed ? theme.tableBackground : theme.pageText,
                backgroundColor: isPressed ? theme.pageText : undefined,
              }}
            >
              {size}
            </Button>
          );
        })}
      </View>
      <span style={{ color: theme.pageTextSubdued }}>
        <Trans>months</Trans>
      </span>
    </View>
  );
}
