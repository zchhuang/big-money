import { send } from '@actual-app/core/platform/client/connection';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { SimpleFinInitialiseModal } from './SimpleFinInitialiseModal';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(),
  unlisten: vi.fn(),
}));

async function saveToken() {
  const onSuccess = vi.fn();
  render(
    <TestProviders>
      <SimpleFinInitialiseModal onSuccess={onSuccess} />
    </TestProviders>,
  );
  fireEvent.change(screen.getByLabelText('Token:'), {
    target: { value: 'fixture-token' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  return onSuccess;
}

beforeEach(() => {
  vi.mocked(send).mockReset();
});

// The server keeps one SimpleFIN token per financial profile and drops the
// access key claimed from an older one (PROFILES.md, Connector secrets).
it("saves the token as the person's own, with no budget and no per-budget choice", async () => {
  const onSuccess = await saveToken();
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith());
  expect(vi.mocked(send).mock.calls).toEqual([
    ['secret-set', { name: 'simplefin_token', value: 'fixture-token' }],
  ]);
  expect(screen.queryByText('For this budget only')).toBeNull();
});

it('does not report success when saving fails', async () => {
  vi.mocked(send).mockResolvedValueOnce({ error: 'internal' });
  const onSuccess = await saveToken();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Save and continue' }),
    ).toBeEnabled(),
  );
  expect(send).toHaveBeenCalledTimes(1);
  expect(onSuccess).not.toHaveBeenCalled();
});
