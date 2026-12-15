import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

export function WealthAlert({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry: () => void;
}) {
  return (
    <View
      role="alert"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 10,
        color: theme.errorText,
      }}
    >
      <span style={{ flex: '1 1 240px' }}>{children}</span>
      <Button variant="normal" onPress={onRetry}>
        <Trans>Try again</Trans>
      </Button>
    </View>
  );
}
