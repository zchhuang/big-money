import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { KIND_ORDER, kindStyle } from './kindStyles';
import { useKindLabels } from './useKindLabels';

/** Names every way a month's column is drawn. */
export function KindKey() {
  const labels = useKindLabels();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: '4px 16px',
        fontSize: 13,
        color: theme.pageTextSubdued,
      }}
    >
      {KIND_ORDER.map(kind => (
        <span
          key={kind}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <span
            aria-hidden
            style={{
              width: 12,
              height: 12,
              borderRadius: 2,
              flexShrink: 0,
              ...kindStyle(kind),
            }}
          />
          {labels[kind]}
        </span>
      ))}
    </View>
  );
}
