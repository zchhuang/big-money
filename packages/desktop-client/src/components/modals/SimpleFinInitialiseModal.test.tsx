import { send } from '@actual-app/core/platform/client/connection';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { SimpleFinInitialiseModal } from './SimpleFinInitialiseModal';

vi.mock('#hooks/useCurrentAccess', () => ({
  useCurrentAccess: () => ({ cloudFileId: 'budget-a', isAdmin: true }),
}));

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
}));

async function switchToGlobal() {
  const onSuccess = vi.fn();
  render(
    <TestProviders>
      <SimpleFinInitialiseModal
        credentialSource="per-budget-file"
        onSuccess={onSuccess}
      />
    </TestProviders>,
  );
  fireEvent.click(screen.getByLabelText('For this budget only'));
  fireEvent.change(screen.getByLabelText('Token:'), {
    target: { value: 'new-global-token' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  return onSuccess;
}

beforeEach(() => {
  vi.mocked(send).mockReset();
});

// The server keeps one SimpleFIN pair per financial profile, so a budget has
// no pair of its own to clear: clearing one after saving would delete the
// token just saved (PROFILES.md, Connector secrets).
it('saves the token and clears nothing after it when switching to shared credentials', async () => {
  const onSuccess = await switchToGlobal();
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(false));
  expect(vi.mocked(send).mock.calls).toEqual([
    [
      'secret-set',
      { name: 'simplefin_token', value: 'new-global-token', fileId: null },
    ],
    ['secret-set', { name: 'simplefin_accessKey', value: null, fileId: null }],
  ]);
});

it('does not report success when clearing the old access key fails', async () => {
  vi.mocked(send)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ error: 'internal' });
  const onSuccess = await switchToGlobal();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Save and continue' }),
    ).toBeEnabled(),
  );
  expect(send).toHaveBeenCalledTimes(2);
  expect(onSuccess).not.toHaveBeenCalled();
});
