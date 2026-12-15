import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Swatch } from '#components/charts/Swatch';

import { Amount } from './Amount';

type MonthDetailsProps = {
  title: string;
  rows: Array<{ key: string; label: string; value: number; color?: string }>;
};

/** A month's figures, on hover. */
export function MonthDetails({ title, rows }: MonthDetailsProps) {
  return (
    <View style={{ gap: 2, padding: '2px 4px', fontSize: 12 }}>
      <span style={{ color: theme.pageTextSubdued }}>{title}</span>
      {rows.map(({ key, label, value, color }) => (
        <View
          key={key}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            fontWeight: color === undefined ? 600 : undefined,
          }}
        >
          {color !== undefined && <Swatch color={color} />}
          <span style={{ flex: 1, paddingRight: 12 }}>{label}</span>
          <Amount value={value} />
        </View>
      ))}
    </View>
  );
}
