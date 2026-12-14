import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { render, screen } from '@testing-library/react';

import { ConnectionsRedirect } from './ConnectionsRedirect';

function Landed() {
  const location = useLocation();
  return <p>{`${location.pathname}${location.search}`}</p>;
}

describe('ConnectionsRedirect', () => {
  it.each([
    [
      '/bank-sync?connection=fixture-item',
      '/connections?connection=fixture-item',
    ],
    ['/bank-sync/account/acct-1/edit', '/connections'],
  ])('sends %s to %s', async (from, to) => {
    render(
      <MemoryRouter initialEntries={[from]}>
        <Routes>
          <Route
            path="/bank-sync/*"
            element={<ConnectionsRedirect to="/connections" />}
          />
          <Route path="/connections" element={<Landed />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText(to)).toBeVisible();
  });
});
