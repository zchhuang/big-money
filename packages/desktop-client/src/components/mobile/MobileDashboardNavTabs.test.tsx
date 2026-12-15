import { MemoryRouter, Route, Routes } from 'react-router';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createTestQueryClient, TestProviders } from '#mocks';

import { MobileDashboardNavTabs } from './MobileDashboardNavTabs';

// The tab bar reads the alerts count; nothing is unread here.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(async () => ({ data: { enabled: true, alerts: [], unread: 0 } })),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));
vi.mock('#hooks/useDashboardPages', () => ({
  useDashboardPages: () => ({ data: [{ id: 'main-dashboard' }] }),
}));

describe('MobileDashboardNavTabs', () => {
  it('keeps navigation available on a saved dashboard', () => {
    renderAt('/reports/main-dashboard');
    expect(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    ).toBeInTheDocument();
    // Reports is a link on More, so More is the tab that is here.
    expect(screen.getByRole('link', { name: 'More' })).toHaveAttribute(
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
    <TestProviders queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/reports/:dashboardId"
            element={<MobileDashboardNavTabs />}
          />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}
