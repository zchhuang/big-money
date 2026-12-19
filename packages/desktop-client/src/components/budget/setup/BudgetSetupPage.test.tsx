import { MemoryRouter, Route, Routes } from 'react-router';

import { render, screen } from '@testing-library/react';

import { BudgetSetupPage } from './BudgetSetupPage';

// Until track T3 builds it, the address opens the Budget page. T4's
// `/budget/one-offs` is tested in `one-offs/OneOffsPage.test.tsx`.
describe.each([['/budget/setup', <BudgetSetupPage key="setup" />]])(
  '%s',
  (path, page) => {
    it('opens the Budget page until it is built', () => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path} element={page} />
            <Route path="/budget" element={<p>Budget page</p>} />
          </Routes>
        </MemoryRouter>,
      );
      expect(screen.getByText('Budget page')).toBeInTheDocument();
    });
  },
);
