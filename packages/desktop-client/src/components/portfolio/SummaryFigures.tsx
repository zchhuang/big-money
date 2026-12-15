import type { ReactNode } from 'react';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Amount } from './Amount';
import type { Sum } from './holdingRows';
import type { MoneyFormat } from './usePortfolioMoney';

export type SummaryCell = {
  key: string;
  label: string;
  figure: ReactNode;
  /** Under the figure: what it is of, or what it leaves out. */
  context: string;
};

type SummaryFiguresProps = {
  /** Names the figures, for assistive technology. */
  label: string;
  valueLabel: string;
  value: Sum;
  valueNote: string | null;
  money: MoneyFormat;
  cells: readonly SummaryCell[];
};

/** The value, large, then the figures around it. */
export function SummaryFigures({
  label,
  valueLabel,
  value,
  valueNote,
  money,
  cells,
}: SummaryFiguresProps) {
  const { isNarrowWidth } = useResponsive();

  return (
    <View
      role="group"
      aria-label={label}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        gap: isNarrowWidth ? '12px 24px' : 32,
      }}
    >
      <View
        role="group"
        aria-label={valueLabel}
        style={{ flexBasis: isNarrowWidth ? '100%' : undefined }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: 12,
            fontWeight: 400,
            color: theme.pageTextSubdued,
          }}
        >
          {valueLabel}
        </h2>
        <Amount
          sum={value}
          money={money}
          style={{
            fontSize: 30,
            fontWeight: 600,
            letterSpacing: '-0.03em',
            lineHeight: 1.15,
          }}
        />
        {valueNote && (
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {valueNote}
          </span>
        )}
      </View>
      {cells.map(cell => (
        <View
          key={cell.key}
          role="group"
          aria-label={cell.label}
          style={{ gap: 1 }}
        >
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {cell.label}
          </span>
          <span style={{ fontSize: 18, fontWeight: 500 }}>{cell.figure}</span>
          <span
            style={{
              ...styles.tnum,
              fontSize: 12,
              color: theme.pageTextSubdued,
            }}
          >
            {cell.context}
          </span>
        </View>
      ))}
    </View>
  );
}
