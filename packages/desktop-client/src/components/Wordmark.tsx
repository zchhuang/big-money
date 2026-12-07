import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';

export function Wordmark() {
  const { t } = useTranslation();
  return (
    <Text
      aria-label={t('Know Thy Wealth')}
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
