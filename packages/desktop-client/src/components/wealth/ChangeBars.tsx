import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { ChangeFigure } from './ChangeFigure';
import type { WaterfallStep } from './WaterfallChart';

/** The waterfall for a phone: one bar a row, all from the same edge. */
export function ChangeBars({
  label,
  steps,
}: {
  label: string;
  steps: WaterfallStep[];
}) {
  const most = Math.max(1, ...steps.map(step => Math.abs(step.change ?? 0)));
  return (
    <View role="list" aria-label={label} style={{ gap: 10 }}>
      {steps.map(({ key, label: name, change, caption, isNeutral }) => (
        <div
          key={key}
          role="listitem"
          style={{
            display: 'grid',
            gridTemplateColumns: '92px minmax(0, 1fr) auto',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>{name}</span>
          <div
            style={{
              height: 10,
              width: `${(Math.abs(change ?? 0) / most) * 100}%`,
              minWidth: change ? 2 : 0,
              borderRadius: 2,
              backgroundColor: isNeutral
                ? theme.pageTextSubdued
                : (change ?? 0) > 0
                  ? theme.numberPositive
                  : theme.numberNegative,
            }}
          />
          {change === null ? (
            <span style={{ color: theme.pageTextSubdued }}>{caption}</span>
          ) : (
            <ChangeFigure
              amount={change}
              style={isNeutral ? { color: theme.pageTextSubdued } : undefined}
            />
          )}
        </div>
      ))}
    </View>
  );
}
