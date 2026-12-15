import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';

import { APP_NAME } from '#appName';

export function Wordmark() {
  return (
    <Text
      style={{
        color: theme.pageText,
        fontSize: 17,
        fontWeight: 700,
        letterSpacing: '-0.02em',
        whiteSpace: 'nowrap',
      }}
    >
      {APP_NAME}
    </Text>
  );
}
