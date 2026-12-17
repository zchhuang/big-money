import { theme } from '@actual-app/components/theme';
import { render, screen } from '@testing-library/react';

import { FiguresLine } from '#components/accounts/FiguresLine';
import { DayHeading } from '#components/transactions/table/DayHeading';
import { TotalFigure } from '#components/wealth/TotalFigure';
import { TestProviders } from '#mocks';

import { balanceColor, changeColor } from './moneyColor';

const day = {
  date: '2017-01-01',
  count: 2,
  out: -12_000,
  in: 5_000,
  transfers: -3_000,
  starting: 0,
  revalued: 0,
};

describe('money colors', () => {
  it('colors a balance only when it is below zero', () => {
    expect(balanceColor(-1)).toBe(theme.numberNegative);
    expect(balanceColor(0)).toBeUndefined();
    expect(balanceColor(1)).toBeUndefined();
    expect(balanceColor(null)).toBeUndefined();
  });

  it('colors a change by its direction', () => {
    expect(changeColor(-1)).toBe(theme.numberNegative);
    expect(changeColor(1)).toBe(theme.numberPositive);
    expect(changeColor(0)).toBeUndefined();
    expect(changeColor(null)).toBeUndefined();
  });

  it('shows a debt in red and keeps its minus sign', () => {
    render(
      <TestProviders>
        <TotalFigure total={{ value: -150_000, unknown: 0 }} />
        <TotalFigure total={{ value: 90_000, unknown: 0 }} />
      </TestProviders>,
    );
    expect(screen.getByText('−1,500.00')).toHaveStyle({
      color: theme.numberNegative,
    });
    expect(screen.getByText('900.00')).not.toHaveStyle({
      color: theme.numberNegative,
    });
  });

  it('colors what a day moved', () => {
    render(
      <TestProviders>
        <DayHeading date={day.date} height={40} figures={day} insetRight={0} />
      </TestProviders>,
    );
    expect(screen.getByText('−120.00')).toHaveStyle({
      color: theme.numberNegative,
    });
    expect(screen.getByText('+50.00')).toHaveStyle({
      color: theme.numberPositive,
    });
  });

  it('colors out and in, but not transfers', () => {
    render(
      <TestProviders>
        <FiguresLine figures={[day]} />
      </TestProviders>,
    );
    expect(screen.getByText('−120.00')).toHaveStyle({
      color: theme.numberNegative,
    });
    expect(screen.getByText('+50.00')).toHaveStyle({
      color: theme.numberPositive,
    });
    expect(screen.getByText('−30.00')).toHaveStyle({ color: theme.pageText });
  });
});
