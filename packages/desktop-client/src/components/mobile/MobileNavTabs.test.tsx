import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { createTestQueryClient, TestProviders } from '#mocks';

import { MobileNavTabs } from './MobileNavTabs';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

function renderTabs(unread: number) {
  vi.mocked(send).mockImplementation((async () => ({
    data: { enabled: true, alerts: [], unread },
  })) as unknown as typeof send);
  render(
    <TestProviders queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/budget']}>
        <MobileNavTabs />
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('MobileNavTabs', () => {
  it('shows unread alerts on the More tab, where Alerts lives', async () => {
    renderTabs(2);
    expect(
      await screen.findByRole('link', { name: 'More, 2 unread alerts' }),
    ).toHaveTextContent('More2');
    // Only More: the other tabs are not where alerts are.
    expect(screen.getByRole('link', { name: 'Budget' })).toBeInTheDocument();
  });

  it('shows nothing on More when nothing is unread', async () => {
    renderTabs(0);
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    expect(screen.getByRole('link', { name: 'More' })).toHaveTextContent(
      /^More$/,
    );
  });
});
