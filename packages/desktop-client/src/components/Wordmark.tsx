import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';

import { APP_NAME } from '#appName';

export function Wordmark() {
  return (
    <Text
      role="img"
      aria-label={APP_NAME}
      style={{
        ...styles.tnum,
        color: theme.pageText,
        fontSize: 17,
        fontWeight: 600,
        whiteSpace: 'nowrap',
      }}
    >
      <span aria-hidden="true" style={{ color: theme.brand }}>
        $
      </span>
      knowthywealth
    </Text>
  );
}
