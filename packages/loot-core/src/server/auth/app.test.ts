import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as asyncStorage from '#platform/server/asyncStorage';
// Imported from the server entry rather than ./app, so main loads first.
import { handlers } from '#server/main';
import { setServer } from '#server/server-config';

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
