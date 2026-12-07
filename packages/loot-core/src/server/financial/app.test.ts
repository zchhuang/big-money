import * as asyncStorage from '#platform/server/asyncStorage';
import * as db from '#server/db';
import { PostError } from '#server/errors';
import * as requests from '#server/post';
import { loadPrefs, savePrefs } from '#server/prefs';
import { getServer } from '#server/server-config';

import { app } from './app';

const getAccounts = app.handlers['financial-accounts-get'];
const mapAccount = app.handlers['financial-account-map'];
const serverAccount = {
  id: 'canonical-checking',
  name: 'Fixture checking',
  type: 'bank',
  currency: { code: 'USD', scale: 2 },
  actualAccountId: 'acct-open',
  importStartDate: '2026-11-01',
};

beforeEach(async () => {
  vi.resetAllMocks();
  await global.emptyDatabase()();
  await loadPrefs();
  await savePrefs({ cloudFileId: 'financial-budget' });
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
  await db.insertAccount({ id: 'acct-open', name: 'Checking' });
  await db.insertAccount({ id: 'acct-closed', name: 'Old', closed: 1 });
});
afterEach(() => vi.restoreAllMocks());

describe('financial account handlers', () => {
  it("maps an account through the server with the user's session and this budget", async () => {
    const request = vi.spyOn(requests, 'post').mockResolvedValue(serverAccount);
    const result = await mapAccount({
      id: 'canonical/checking',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
    });
    expect(result).toEqual({ data: serverAccount });
    expect(request).toHaveBeenCalledWith(
      getServer()?.FINANCIAL_SERVER + '/accounts/canonical%2Fchecking/map',
      { actualAccountId: 'acct-open', importStartDate: '2026-11-01' },
      {
        'X-ACTUAL-TOKEN': 'test-token',
        'X-Actual-File-Id': 'financial-budget',
      },
    );
  });

  it.each([
    ['an account that does not exist', 'acct-missing', 'account-not-found'],
    ['a closed account', 'acct-closed', 'account-closed'],
  ])(
    'refuses to map to %s without calling the server',
    async (_case, actualAccountId, error) => {
      const request = vi.spyOn(requests, 'post');
      expect(
        await mapAccount({
          id: 'canonical-checking',
          actualAccountId,
          importStartDate: null,
        }),
      ).toEqual({ error });
      expect(request).not.toHaveBeenCalled();
    },
  );

  it('does not call the server for a signed-out user or a budget that is not synced', async () => {
    const request = vi.spyOn(requests, 'post');
    vi.mocked(asyncStorage.getItem).mockResolvedValue(undefined);
    expect(await getAccounts()).toEqual({ error: 'unauthorized' });
    vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
    await savePrefs({ cloudFileId: undefined });
    expect(await getAccounts()).toEqual({ error: 'budget-not-synced' });
    expect(request).not.toHaveBeenCalled();
  });

  it("returns the server's reason when it refuses a request", async () => {
    vi.spyOn(requests, 'post').mockRejectedValue(
      new PostError('financial-account-already-mapped'),
    );
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
      }),
    ).toEqual({ error: 'financial-account-already-mapped' });
  });
});
