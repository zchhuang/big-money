import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { CategorySuggestion } from '@actual-app/core/shared/suggested-budget/models';

/** A category's full months at the size of a word; the row says it in text. */
export function CategoryMonths({
  months,
}: {
  months: CategorySuggestion['months'];
}) {
  const height = 30;
  const most = Math.max(1, ...months.map(({ spent }) => spent));
  const size = (value: number) => (Math.max(0, value) / most) * height;
  return (
    <View
      aria-hidden
      style={{
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'flex-end',
        gap: 3,
        height,
      }}
    >
      {months.map(({ month, spent, leftOut }) => (
        <View key={month} style={{ width: 9, gap: 1 }}>
          {leftOut > 0 && (
            <div
              style={{
                boxSizing: 'border-box',
                height: Math.max(2, size(leftOut) - 1),
                border: `1px solid ${theme.chartSeries1}`,
              }}
            />
          )}
          <div
            style={{
              height: size(spent - Math.max(0, leftOut)),
              backgroundColor: theme.chartSeries1,
            }}
          />
        </View>
      ))}
    </View>
  );
}
