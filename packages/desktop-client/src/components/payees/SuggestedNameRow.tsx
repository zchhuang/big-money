import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { PayeeNameSuggestion } from '@actual-app/core/server/payees/suggest-names';

import { Checkbox } from '#components/forms';

export type NameChoice = {
  suggestion: PayeeNameSuggestion;
  /** As suggested, or as the owner changed it. */
  name: string;
  isUsed: boolean;
  isDismissed: boolean;
};

type SuggestedNameRowProps = {
  choice: NameChoice;
  onChange: (change: Partial<NameChoice>) => void;
  onDismiss: (isDismissed: boolean) => void;
};

export function SuggestedNameRow({
  choice: { suggestion, name, isUsed, isDismissed },
  onChange,
  onDismiss,
}: SuggestedNameRowProps) {
  const { t } = useTranslation();
  const current = suggestion.payees.map(payee => payee.name).join(', ');
  const bankNames = suggestion.payees
    .flatMap(payee => payee.bankNames)
    .join(', ');

  return (
    <View
      role="listitem"
      aria-label={current}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        padding: `${spacing.sm}px ${spacing.md}px`,
        borderBottom: `1px solid ${theme.tableBorder}`,
        flexShrink: 0,
      }}
    >
      <Checkbox
        aria-label={t('Use the name for {{current}}', { current })}
        checked={isUsed && !isDismissed}
        disabled={isDismissed}
        onChange={event => onChange({ isUsed: event.target.checked })}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ overflowWrap: 'anywhere' }}>{current}</Text>
        {bankNames !== current && (
          <Text
            style={{
              ...styles.smallText,
              color: theme.pageTextSubdued,
              overflowWrap: 'anywhere',
            }}
          >
            {bankNames}
          </Text>
        )}
      </View>
      {isDismissed ? (
        <Text style={{ flex: 1, color: theme.pageTextSubdued }}>
          <Trans>Keeps its name</Trans>
        </Text>
      ) : (
        <Input
          aria-label={t('New name for {{current}}', { current })}
          value={name}
          onChangeValue={value => onChange({ name: value, isUsed: true })}
          style={{ flex: 1, minWidth: 0 }}
        />
      )}
      <Button
        variant="bare"
        style={{ width: 70 }}
        aria-label={
          isDismissed
            ? t('Bring back the suggestion for {{current}}', { current })
            : t('Dismiss the suggestion for {{current}}', { current })
        }
        onPress={() => onDismiss(!isDismissed)}
      >
        {isDismissed ? <Trans>Undo</Trans> : <Trans>Dismiss</Trans>}
      </Button>
    </View>
  );
}
