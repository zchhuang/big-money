import { MemoryRouter, Route, Routes } from 'react-router';

import type { BudgetOverTime } from '@actual-app/core/shared/budget-over-time';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MonthActions } from '#components/budget/overTime/MonthActions';
import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

function budgetWith(budgeted: number): BudgetOverTime {
  return {
    months: [
      {
        month: '2017-01',
        spent: 0,
        budgeted,
        isSoFar: true,
        byGroup: {},
        rest: { spent: 0, back: 0 },
      },
    ],
    groups: [],
    named: [],
    hasRest: false,
    income: 0,
    available: 0,
    isProjected: false,
    overspent: [],
  };
}

function renderActions(budgeted: number) {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/budget']}>
        <Routes>
          <Route
            path="/budget"
            element={
              <MonthActions
                budgetType="envelope"
                budget={budgetWith(budgeted)}
                month="2017-01"
                onBudgetAction={() => undefined}
              />
            }
          />
          <Route path="/budget/setup" element={<p>Budget setup</p>} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('SetUpFromSpendingButton on the Budget page', () => {
  it('opens setup from a month with nothing budgeted', async () => {
    renderActions(0);
    await userEvent.click(
      screen.getByRole('button', { name: 'Set up from your spending' }),
    );
    expect(screen.getByText('Budget setup')).toBeInTheDocument();
  });

  it('is not offered once the month has a budget', () => {
    renderActions(150_00);
    expect(
      screen.queryByRole('button', { name: 'Set up from your spending' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Fill the month/ }),
    ).toBeInTheDocument();
  });
});
