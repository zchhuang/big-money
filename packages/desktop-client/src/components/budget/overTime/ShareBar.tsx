import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';

type ShareBarProps = {
  spent: number;
  due: number;
  budgeted: number;
  /** The amount the whole width stands for, shared by the bars beside it. */
  scale: number;
  color: string;
};

/**
 * Solid is spent, hollow is scheduled and not paid yet, and the tick is the
 * budget. The figures stand beside it, so assistive technology skips it.
 */
export function ShareBar({
  spent,
  due,
  budgeted,
  scale,
  color,
}: ShareBarProps) {
  const { isNarrowWidth } = useResponsive();
  const height = isNarrowWidth ? 8 : 10;
  const part = (value: number) =>
    scale > 0 ? Math.min(100, Math.max(0, (value / scale) * 100)) : 0;
  const start = part(spent);
  const bar = {
    position: 'absolute',
    left: 0,
    top: 3,
    height,
    borderRadius: 2,
  } as const;
  return (
    <span
      aria-hidden
      style={{
        position: 'relative',
        display: 'block',
        height: height + 6,
        marginRight: 2,
      }}
    >
      <span
        style={{
          ...bar,
          width: `${part(budgeted)}%`,
          backgroundColor: theme.tableBorder,
        }}
      />
      <span style={{ ...bar, width: `${start}%`, backgroundColor: color }} />
      {due > 0 && (
        <span
          style={{
            ...bar,
            left: `calc(${start}% + ${start > 0 ? 2 : 0}px)`,
            width: `max(4px, ${part(due + Math.max(0, spent)) - start}% - 2px)`,
            border: `1.5px solid ${color}`,
            backgroundColor: theme.tableBackground,
          }}
        />
      )}
      {budgeted > 0 && (
        <span
          style={{
            position: 'absolute',
            top: 0,
            left: `${part(budgeted)}%`,
            width: 2,
            height: height + 6,
            backgroundColor: theme.pageText,
          }}
        />
      )}
    </span>
  );
}
