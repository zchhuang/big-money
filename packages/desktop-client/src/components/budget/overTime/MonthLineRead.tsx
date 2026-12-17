import { Trans } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useWideLayout } from '#hooks/useWideLayout';

import { MonthAnswer } from './MonthAnswer';
import { MonthLineChart } from './MonthLineChart';
import { StillDue } from './StillDue';
import { useMonthLine } from './useMonthLine';
import type { MonthLineInput } from './useMonthLine';

/** The sentence, the line and the bills, once the days are read. */
export function MonthLineRead(input: MonthLineInput) {
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const state = useMonthLine(input);
  const height = isNarrowWidth ? 200 : isWide ? 360 : 270;

  if (state.kind === 'failed') {
    return (
      <span style={{ color: theme.errorText }}>
        <Trans>The month&apos;s line could not be read.</Trans>
      </span>
    );
  }
  if (state.kind === 'loading') {
    // Holds the place of the sentence and the chart.
    return <View aria-busy style={{ height: height + 74 }} />;
  }
  const { line, due, isWithoutBills } = state;
  const hasDue = line.when !== 'past' && !isWithoutBills;
  return (
    <View
      style={{
        display: 'grid',
        gridTemplateColumns:
          atLeastMediumWidth && hasDue
            ? `minmax(0, 1fr) ${isWide ? 'minmax(420px, 25%)' : '340px'}`
            : 'minmax(0, 1fr)',
        alignItems: 'start',
        gap: isNarrowWidth ? 14 : 24,
      }}
    >
      <View style={{ minWidth: 0, gap: 12 }}>
        <MonthAnswer line={line} isWithoutBills={isWithoutBills} />
        <MonthLineChart line={line} due={due} height={height} />
      </View>
      {hasDue && <StillDue line={line} due={due} today={input.today} />}
    </View>
  );
}
