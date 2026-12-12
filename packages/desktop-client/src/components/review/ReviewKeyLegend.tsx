import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

/** The queue's keys, always visible on desktop so they are learned in use. */
export function ReviewKeyLegend() {
  const { t } = useTranslation();
  const keys = [
    ['↑ ↓', t('move')],
    ['x', t('select')],
    ['⏎', t('categorize')],
    ['a', t('accept')],
    ['d', t('dismiss')],
    ['s', t('split')],
    ['z', t('undo')],
  ];
  return (
    <View
      aria-label={t('Keyboard shortcuts')}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: '4px 14px' }}
    >
      {keys.map(([key, label]) => (
        <Text key={key} style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Text
            style={{
              ...styles.tnum,
              color: theme.pageText,
              border: `1px solid ${theme.tableBorder}`,
              borderRadius: 4,
              padding: '0 5px',
              marginRight: 5,
            }}
          >
            {key}
          </Text>
          {label}
        </Text>
      ))}
    </View>
  );
}
