import { MemoryRouter, Route, Routes } from 'react-router';

import { render, screen } from '@testing-library/react';

import { OneOffsPage } from '#components/budget/one-offs/OneOffsPage';

import { BudgetSetupPage } from './BudgetSetupPage';

// Until tracks T3 and T4 build them, both addresses open the Budget page.
describe.each([
  ['/budget/setup', <BudgetSetupPage key="setup" />],
  ['/budget/one-offs', <OneOffsPage key="one-offs" />],
])('%s', (path, page) => {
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
});
