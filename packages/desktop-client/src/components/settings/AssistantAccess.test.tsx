import { send } from '@actual-app/core/platform/client/connection';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { AssistantAccess } from './AssistantAccess';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
}));

type Key = {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
};

// Stands in for the server: a key made is listed, one removed is gone.
function serve(keys: Key[], errors: Record<string, string> = {}) {
  vi.mocked(send).mockImplementation((async (
    name: string,
    args: { name: string; id: string },
  ) => {
    if (errors[name]) return { error: errors[name] };
    if (name === 'subscribe-get-read-keys') return { keys: [...keys] };
    if (name === 'subscribe-create-read-key') {
      const key = {
        id: 'new',
        name: args.name,
        createdAt: 1,
        lastUsedAt: null,
      };
      keys.push(key);
      return { ...key, key: 'bmread_fixture' };
    }
    keys.splice(
      keys.findIndex(key => key.id === args.id),
      1,
    );
    return {};
  }) as unknown as typeof send);
}

describe('AssistantAccess', () => {
  it('says that what is read goes to the company behind the assistant', () => {
    serve([]);
    render(<AssistantAccess />, { wrapper: TestProviders });
    expect(screen.getByText(/that is Anthropic/)).toBeInTheDocument();
  });

  it('shows a new key until it is dismissed, then only its name', async () => {
    const user = userEvent.setup();
    serve([]);
    render(<AssistantAccess />, { wrapper: TestProviders });

    await user.type(screen.getByLabelText('Key name'), 'Claude');
    await user.click(screen.getByRole('button', { name: 'Create key' }));

    expect(await screen.findByText('bmread_fixture')).toBeInTheDocument();
    expect(await screen.findByText('Never used')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('bmread_fixture')).not.toBeInTheDocument();
    expect(screen.getByText('Claude')).toBeInTheDocument();
  });

  it('removes a key', async () => {
    const user = userEvent.setup();
    serve([{ id: 'a', name: 'Old Mac', createdAt: 1, lastUsedAt: null }]);
    render(<AssistantAccess />, { wrapper: TestProviders });

    await user.click(
      await screen.findByRole('button', { name: 'Remove Old Mac' }),
    );
    await waitFor(() =>
      expect(screen.queryByText('Old Mac')).not.toBeInTheDocument(),
    );
  });

  it('says so when a key could not be removed', async () => {
    const user = userEvent.setup();
    serve([{ id: 'a', name: 'Old Mac', createdAt: 1, lastUsedAt: null }], {
      'subscribe-remove-read-key': 'network-failure',
    });
    render(<AssistantAccess />, { wrapper: TestProviders });

    await user.click(
      await screen.findByRole('button', { name: 'Remove Old Mac' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'network-failure',
    );
    expect(screen.getByText('Old Mac')).toBeInTheDocument();
  });
});
