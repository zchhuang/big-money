import { theme } from '@actual-app/components/theme';
import { Tooltip } from '@actual-app/components/tooltip';
import { View } from '@actual-app/components/view';

import { PrivacyFilter } from '#components/PrivacyFilter';
import { useWideLayout } from '#hooks/useWideLayout';
import { changeColor } from '#util/moneyColor';

import { layOutWaterfall } from './waterfall';

export type WaterfallStep = {
  key: string;
  label: string;
  change: number | null;
  /** Over its bar, short. */
  caption: string;
  /** In full, when pointed at. */
  details: string;
  /** Not a gain or a loss, such as an account added. */
  isNeutral?: boolean;
};

type WaterfallChartProps = {
  label: string;
  start: { label: string; value: number; caption: string; details: string };
  end: { label: string; caption: string; details: string };
  steps: WaterfallStep[];
};

const HEIGHT = 200;
const WIDE_HEIGHT = 340;
// Room over the tallest bar for its figure.
const HEAD = 24;
const MARK = 4;

/** From one balance to the next, one change at a time. */
export function WaterfallChart({
  label,
  start,
  end,
  steps,
}: WaterfallChartProps) {
  const layout = layOutWaterfall(start.value, steps);
  const last = layout.bars.at(-1)?.level ?? layout.start;
  const { isWide } = useWideLayout();
  const chartHeight = isWide ? WIDE_HEIGHT : HEIGHT;
  const plot = chartHeight - HEAD - MARK;

  const columns = [
    {
      ...start,
      key: 'start',
      bottom: layout.start,
      top: layout.start,
      level: layout.start,
      color: theme.pageTextSubdued,
      captionColor: undefined,
    },
    ...steps.map((step, index) => ({
      ...step,
      ...layout.bars[index],
      color:
        (step.isNeutral ? undefined : changeColor(step.change)) ??
        theme.pageTextSubdued,
      captionColor: step.isNeutral ? undefined : changeColor(step.change),
    })),
    {
      ...end,
      key: 'end',
      bottom: last,
      top: last,
      level: last,
      color: theme.pageText,
      captionColor: undefined,
    },
  ];

  return (
    <View role="img" aria-label={label} style={{ flexDirection: 'row' }}>
      {columns.map((column, index) => {
        const isEdge = index === 0 || index === columns.length - 1;
        const height = Math.max(
          (column.top - column.bottom) * plot,
          isEdge ? MARK : 2,
        );
        return (
          <View key={column.key} style={{ flex: 1, minWidth: 0 }}>
            <Tooltip
              content={<PrivacyFilter>{column.details}</PrivacyFilter>}
              placement="top"
              offset={4}
            >
              <View style={{ gap: 8 }}>
                <View style={{ position: 'relative', height: chartHeight }}>
                  <div
                    style={{
                      position: 'absolute',
                      left: '15%',
                      right: '15%',
                      bottom: column.bottom * plot,
                      height,
                      borderRadius: 2,
                      backgroundColor: column.color,
                    }}
                  />
                  {index < columns.length - 1 && (
                    <div
                      style={{
                        position: 'absolute',
                        left: '85%',
                        width: '30%',
                        bottom: column.level * plot + 1,
                        borderTop: `1px dashed ${theme.pageTextSubdued}`,
                      }}
                    />
                  )}
                  <span
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: column.bottom * plot + height + 4,
                      textAlign: 'center',
                      whiteSpace: 'nowrap',
                      fontSize: 12,
                      color: column.captionColor,
                      fontWeight: isEdge ? 600 : 400,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    <PrivacyFilter>{column.caption}</PrivacyFilter>
                  </span>
                </View>
                <span
                  style={{
                    textAlign: 'center',
                    fontSize: 12,
                    color: theme.pageTextSubdued,
                  }}
                >
                  {column.label}
                </span>
              </View>
            </Tooltip>
          </View>
        );
      })}
    </View>
  );
}
