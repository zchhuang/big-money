import { MemoryRouter, Route, Routes } from 'react-router';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MobileDashboardNavTabs } from './MobileDashboardNavTabs';

vi.mock('#hooks/useDashboardPages', () => ({
  useDashboardPages: () => ({ data: [{ id: 'main-dashboard' }] }),
}));

describe('MobileDashboardNavTabs', () => {
  it('keeps navigation available on a saved dashboard', () => {
    renderAt('/reports/main-dashboard');
    expect(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reports' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it.each(['custom', 'forecast', 'net-worth'])(
    'does not cover the %s report with dashboard navigation',
    path => {
      renderAt(`/reports/${path}`);
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    },
  );
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/reports/:dashboardId"
          element={<MobileDashboardNavTabs />}
        />
      </Routes>
    </MemoryRouter>,
  );
}
