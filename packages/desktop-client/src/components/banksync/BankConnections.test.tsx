import { send } from '@actual-app/core/platform/client/connection';
import type { BankConnectionEntity } from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { BankConnections } from './BankConnections';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const recent = new Date(Date.now() - 4 * 60_000).toISOString();
function connection(
  id: string,
  name: string,
  health: Partial<BankConnectionEntity['health']>,
): BankConnectionEntity {
  return {
    provider: 'plaid',
    connectionId: id,
    institution: { id: null, name },
    health: {
      state: 'healthy',
      action: null,
      code: null,
      message: null,
      lastSuccessAt: recent,
      lastFailureAt: null,
      nextRunAt: null,
      ...health,
    },
  };
}
const healthy = connection('conn-a', 'Fixture Credit Union', {});
const expired = connection('conn-b', 'Fixture Card Co', {
  state: 'action_needed',
  action: 'reauthorize',
  code: 'ITEM_LOGIN_REQUIRED',
  message: 'Sign in to this connection again.',
});

type Handler = (args?: unknown) => unknown;
function serve(handlers: Record<string, Handler>) {
  vi.mocked(send).mockImplementation(
    (async (name: string, args?: unknown) =>
      handlers[name]?.(args) ?? {}) as typeof send,
  );
}
function renderSection() {
  return render(
    <TestProviders>
      <BankConnections />
    </TestProviders>,
  );
}
function row(name: string) {
  const item = screen
    .getAllByRole('listitem')
    .find(element => within(element).queryByText(name));
  if (!item) throw new Error(`No row for ${name}`);
  return within(item);
}

beforeEach(() => {
  vi.mocked(send).mockReset();
  window.Actual.openURLInBrowser = vi.fn();
});

describe('BankConnections', () => {
  it('shows each connection with its freshness, and the fix only where it is needed', async () => {
    serve({ 'bank-connections-get': () => ({ data: [healthy, expired] }) });
    renderSection();

    expect(await screen.findByText('Fixture Credit Union')).toBeVisible();
    expect(row('Fixture Credit Union').getByRole('status')).toHaveTextContent(
      'ok · 4m',
    );
    expect(
      row('Fixture Credit Union').queryByRole('button', { name: 'Reconnect' }),
    ).toBeNull();
    expect(row('Fixture Card Co').getByRole('status')).toHaveTextContent(
      '! login expired',
    );
    expect(
      row('Fixture Card Co').getByText('Sign in to this connection again.'),
    ).toBeVisible();
    expect(row('Fixture Card Co').getByText('last ok 4m ago')).toBeVisible();
    expect(
      row('Fixture Card Co').getByRole('button', { name: 'Reconnect' }),
    ).toBeVisible();
  });

  it('stays hidden when the server has no bank connections set up', async () => {
    serve({
      'bank-connections-get': () => ({ error: 'plaid-not-configured' }),
    });
    const { container } = renderSection();
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('reconnects in update mode in a new tab and reloads once the person finishes', async () => {
    let finished = false;
    serve({
      'bank-connections-get': () => ({
        data: [finished ? healthy : expired],
      }),
      'bank-connection-link': () => ({
        data: { sessionId: 'session-1', url: 'https://link.fixture.test/s' },
      }),
      'bank-connection-link-complete': () => {
        finished = true;
        return { data: { connectionId: 'conn-b' } };
      },
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Reconnect' }),
    );

    expect(send).toHaveBeenCalledWith('bank-connection-link', {
      connectionId: 'conn-b',
    });
    await waitFor(() =>
      expect(window.Actual.openURLInBrowser).toHaveBeenCalledWith(
        'https://link.fixture.test/s',
      ),
    );
    expect(screen.getByText(/Finish signing in/)).toBeVisible();
    await waitFor(
      () => expect(screen.queryByText('Fixture Credit Union')).toBeVisible(),
      { timeout: 5000 },
    );
    expect(screen.queryByText(/Finish signing in/)).toBeNull();
    expect(send).toHaveBeenCalledWith('bank-connection-link-complete', {
      sessionId: 'session-1',
    });
  });

  it('asks before disconnecting, then removes the connection', async () => {
    let removed = false;
    serve({
      'bank-connections-get': () => ({ data: removed ? [] : [healthy] }),
      'bank-connection-remove': () => {
        removed = true;
        return { data: null };
      },
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Disconnect' }),
    );
    expect(send).not.toHaveBeenCalledWith(
      'bank-connection-remove',
      expect.anything(),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(send).toHaveBeenCalledWith('bank-connection-remove', {
      connectionId: 'conn-a',
    });
    expect(await screen.findByText(/No banks connected yet/)).toBeVisible();
  });
});
