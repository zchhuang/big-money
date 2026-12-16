import * as api from '@actual-app/api';

import { askBudget } from './session';

vi.mock('@actual-app/api', () => ({ init: vi.fn(), internal: null }));

const privacy = { rows: false, hideAccounts: false };

describe('asking a budget', () => {
  it('takes a read-only key and never a login', async () => {
    const base = { serverUrl: 'http://localhost:5007', syncId: 'budget' };
    for (const login of [
      { sessionToken: 'a-session' },
      { email: 'demo@example.com', password: 'fixture' },
    ]) {
      await expect(
        askBudget({ ...base, ...login }, { question: 'budget', privacy }),
      ).rejects.toThrow('read-only key, not a login');
    }
    expect(api.init).not.toHaveBeenCalled();
  });

  it('says how to choose the budget', async () => {
    vi.stubEnv('ACTUAL_SYNC_ID', undefined);
    await expect(
      askBudget(
        { serverUrl: 'http://localhost:5007', readKey: 'bmread_fixture' },
        { question: 'budget', privacy },
      ),
    ).rejects.toThrow('ACTUAL_SYNC_ID');
    vi.unstubAllEnvs();
  });
});
