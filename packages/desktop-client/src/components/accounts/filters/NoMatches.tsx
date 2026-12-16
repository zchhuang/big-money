import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

/** Instead of rows, when the filters leave none. */
export function NoMatches({ onClearAll }: { onClearAll: () => void }) {
  return (
    <View
      style={{
        alignItems: 'flex-start',
        gap: spacing.sm,
        padding: spacing.xl,
        color: theme.pageText,
      }}
    >
      <strong style={{ fontSize: 15, fontWeight: 600 }}>
        <Trans>No transactions match these filters</Trans>
      </strong>
      <span style={{ color: theme.pageTextSubdued }}>
        <Trans>Remove one above, or start again.</Trans>
      </span>
      <Button style={{ marginTop: spacing.sm }} onPress={onClearAll}>
        <Trans>Clear all filters</Trans>
      </Button>
    </View>
  );
}
