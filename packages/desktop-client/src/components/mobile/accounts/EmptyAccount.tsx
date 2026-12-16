import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

type EmptyAccountProps = {
  /** A bank fills it. */
  isLinked: boolean;
  onAdd: () => void;
  /** Missing where no file can go, as in a closed account. */
  onImport: (() => void) | undefined;
};

/** Instead of rows, in an account that has none. */
export function EmptyAccount({ isLinked, onAdd, onImport }: EmptyAccountProps) {
  return (
    <View
      style={{
        alignItems: 'flex-start',
        gap: spacing.sm,
        padding: `${spacing.xl}px ${spacing.lg}px`,
        fontSize: 15,
        color: theme.pageText,
      }}
    >
      <strong style={{ fontWeight: 600 }}>
        <Trans>Nothing in this account yet</Trans>
      </strong>
      <span style={{ lineHeight: 1.5, color: theme.pageTextSubdued }}>
        {isLinked ? (
          <Trans>
            Transactions arrive with the next refresh from the bank.
          </Trans>
        ) : (
          <Trans>
            It is kept by hand, so nothing arrives by itself. Add a transaction,
            or import a file from the bank.
          </Trans>
        )}
      </span>
      <View
        style={{
          flexDirection: 'row',
          gap: spacing.sm,
          marginTop: spacing.sm,
        }}
      >
        <Button size="extra-large" onPress={onAdd}>
          <Trans>Add transaction</Trans>
        </Button>
        {onImport && (
          <Button size="extra-large" onPress={onImport}>
            <Trans>Import file</Trans>
          </Button>
        )}
      </View>
    </View>
  );
}
