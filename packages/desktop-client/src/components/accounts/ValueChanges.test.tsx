import { MemoryRouter, useLocation } from 'react-router';

import type { DayFigures } from '@actual-app/core/server/transactions/figures';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { ValueChanges } from './ValueChanges';

const setHandlers = installFakeBackend();

function month(date: string, revalued: number): DayFigures {
  return {
    date,
    count: 1,
    out: 0,
    in: 0,
    transfers: 0,
    starting: 0,
    revalued,
  };
}

function Address() {
  return <span data-testid="address">{useLocation().pathname}</span>;
}

function renderStrip(days: DayFigures[], onShowMonths?: () => void) {
  setHandlers({
    'transactions-figures': () => days,
    'financial-accounts-get': () => ({
      data: [{ id: 'financial-1', actualAccountId: 'brokerage' }],
    }),
  });
  render(
    <MemoryRouter>
      <TestProviders>
        <ValueChanges accountIds={['brokerage']} onShowMonths={onShowMonths} />
        <Address />
      </TestProviders>
    </MemoryRouter>,
  );
}

const strip = () =>
  screen.findByRole('group', { name: 'Market value changes' });

describe('ValueChanges', () => {
  it('shows the last three months and the whole change', async () => {
    renderStrip([
      month('2026-12-22', 1_000),
      month('2026-11-28', -500),
      month('2026-10-30', 200),
      month('2026-09-30', 4_000),
    ]);

    const group = within(await strip());
    expect(group.getByText('Dec').parentElement).toHaveTextContent('+10.00');
    expect(group.getByText('Nov').parentElement).toHaveTextContent('5.00');
    expect(group.getByText('Oct').parentElement).toHaveTextContent('+2.00');
    expect(group.queryByText('Sep')).not.toBeInTheDocument();
    expect(group.getByText('since Sep 2026').parentElement).toHaveTextContent(
      '+47.00',
    );
  });

  it('opens the account in Portfolio, and lists the months on request', async () => {
    const user = userEvent.setup();
    const onShowMonths = vi.fn();
    renderStrip([month('2026-12-22', 1_000)], onShowMonths);

    await strip();
    await user.click(screen.getByRole('button', { name: 'See each month' }));
    expect(onShowMonths).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: 'Open in Portfolio' }));
    expect(screen.getByTestId('address')).toHaveTextContent(
      '/portfolio/accounts/financial-1',
    );
  });
});
