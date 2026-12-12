import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as asyncStorage from '#platform/server/asyncStorage';
// Imported from the server entry rather than ./app, so main loads first.
import { handlers } from '#server/main';
import { getServer, setServer } from '#server/server-config';

// The shared setup auto-mocks asyncStorage; use its in-memory store instead.
vi.mock('#platform/server/asyncStorage', () =>
  vi.importActual('../../platform/server/asyncStorage/__mocks__/index'),
);

describe('subscribe-get-user', () => {
  beforeEach(async () => {
    await asyncStorage.multiRemove(['did-bootstrap', 'user-token']);
  });

  afterEach(() => {
    setServer(null);
  });

  it('signs nobody in before the app knows its server', async () => {
    setServer(null);
    expect(await handlers['subscribe-get-user']()).toBeNull();
  });

  it('signs nobody in on a device that once budgeted without a server', async () => {
    // Actual's "Don't use a server" and Big Money's old local mode left this
    // flag, which used to count as signed in.
    await asyncStorage.setItem('did-bootstrap', true);
    setServer(null);
    expect(await handlers['subscribe-get-user']()).toBeNull();
  });

  it('needs a session once the server is known', async () => {
    setServer('https://money.example');
    expect(await handlers['subscribe-get-user']()).toBeNull();
  });
});

describe('set-server-url', () => {
  const SESSION = {
    'user-token': 'token-from-old-server',
    'account-user-id': 'old-account',
    lastBudget: 'old-budget',
  } as const;

  beforeEach(async () => {
    await asyncStorage.multiSet([
      ['user-token', SESSION['user-token']],
      ['account-user-id', SESSION['account-user-id']],
      ['lastBudget', SESSION.lastBudget],
    ]);
    await asyncStorage.setItem('server-url', 'https://old.example');
    setServer('https://old.example');
  });

  afterEach(() => {
    setServer(null);
  });

  it('drops the session of another server before talking to the new one', async () => {
    await handlers['set-server-url']({
      url: 'https://money.example/',
      validate: false,
    });

    expect(getServer()?.BASE_SERVER).toBe('https://money.example');
    expect(await asyncStorage.getItem('server-url')).toBe(
      'https://money.example',
    );
    expect(await asyncStorage.getItem('user-token')).toBe(undefined);
    expect(await asyncStorage.getItem('account-user-id')).toBe(undefined);
    expect(await asyncStorage.getItem('lastBudget')).toBe(undefined);
    // With no session there is nothing to validate, and nothing is sent.
    expect(await handlers['subscribe-get-user']()).toBeNull();
  });

  it('keeps the session when the server stays the same', async () => {
    await handlers['set-server-url']({
      url: 'https://old.example',
      validate: false,
    });

    expect(await asyncStorage.getItem('user-token')).toBe(
      'token-from-old-server',
    );
    expect(await asyncStorage.getItem('account-user-id')).toBe('old-account');
  });
});
