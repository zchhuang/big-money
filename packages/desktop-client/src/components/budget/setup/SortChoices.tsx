import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { SpendingKind } from '@actual-app/core/shared/suggested-budget/models';

import { useKindLabels } from './useKindLabels';

type SortChoicesProps = {
  label: string;
  options: readonly SpendingKind[];
  suggested: SpendingKind;
  /** Undefined until the person chooses. */
  value: SpendingKind | undefined;
  onChange: (kind: SpendingKind) => void;
};

/**
 * What a payment is. The suggestion is outlined dashed and nothing is pressed
 * until the person presses it: the app never sorts on its own.
 */
export function SortChoices({
  label,
  options,
  suggested,
  value,
  onChange,
}: SortChoicesProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labels = useKindLabels();
  return (
    <View
      role="group"
      aria-label={label}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}
    >
      {options.map(kind => {
        const isPressed = value === kind;
        const isSuggested = value == null && kind === suggested;
        return (
          <Button
            key={kind}
            variant="bare"
            aria-pressed={isPressed}
            aria-label={
              isSuggested
                ? t('{{kind}}, suggested', { kind: labels[kind] })
                : undefined
            }
            onPress={() => onChange(kind)}
            style={{
              flex: isNarrowWidth ? 1 : undefined,
              minHeight: isNarrowWidth ? styles.mobileMinHeight : 32,
              padding: '5px 10px',
              fontSize: 13,
              border: `1px ${isSuggested ? 'dashed' : 'solid'} ${
                isPressed
                  ? theme.pageText
                  : isSuggested
                    ? theme.pageTextSubdued
                    : theme.tableBorder
              }`,
              borderRadius: 6,
              fontWeight: isPressed ? 600 : 400,
              color: isPressed
                ? theme.tableBackground
                : isSuggested
                  ? theme.pageText
                  : theme.pageTextSubdued,
              backgroundColor: isPressed ? theme.pageText : undefined,
            }}
          >
            {labels[kind]}
          </Button>
        );
      })}
    </View>
  );
}
