import { send } from '@actual-app/core/platform/client/connection';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { EnableBankingInitialiseModal } from './EnableBankingInitialiseModal';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
}));

// The test store has no signed-in administrator: anyone signed in sets up
// their own Enable Banking credentials (PROFILES.md, Connector secrets).
it('lets a person who is not an administrator save their own credentials', async () => {
  vi.mocked(send).mockResolvedValue({ data: { configured: true } });
  const onSuccess = vi.fn();
  render(
    <TestProviders>
      <EnableBankingInitialiseModal onSuccess={onSuccess} />
    </TestProviders>,
  );

  expect(
    screen.queryByText('Only an administrator can configure Enable Banking.'),
  ).toBeNull();
  fireEvent.change(screen.getByLabelText('Application ID:'), {
    target: { value: 'fixture-application' },
  });
  fireEvent.change(screen.getByLabelText('Secret Key (.pem file):'), {
    target: {
      files: [new File(['fixture-key'], 'fixture.pem', { type: 'text/plain' })],
    },
  });
  await screen.findByText('fixture.pem');
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));

  await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  expect(send).toHaveBeenCalledWith('enablebanking-configure', {
    applicationId: 'fixture-application',
    secretKey: 'fixture-key',
  });
});
