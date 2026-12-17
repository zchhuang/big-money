import { getClock } from '@actual-app/crdt';

import * as asyncStorage from '#platform/server/asyncStorage';
import * as connection from '#platform/server/connection';
import * as db from '#server/db';
import { PostError } from '#server/errors';
import {
  readBankBalanceCheck,
  saveBankBalances,
} from '#server/financial-sync/bank-balance';
import * as replacement from '#server/financial-sync/replacement';
import {
  readReplacement,
  REPLACEMENT_LIMITS,
  writeReplacement,
} from '#server/financial-sync/replacement';
import * as requests from '#server/post';
import { loadPrefs, savePrefs } from '#server/prefs';
import { getServer } from '#server/server-config';
import type {
  LedgerPlan,
  RefundReviewEntry,
  TransferReviewEntry,
} from '#types/models';

import { app } from './app';

const getAccounts = app.handlers['financial-accounts-get'];
const mapAccount = app.handlers['financial-account-map'];
const previewAccount = app.handlers['financial-account-preview'];
const reviewHeld = app.handlers['financial-held-review'];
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
      {
        actualAccountId: 'acct-open',
        importStartDate: '2026-11-01',
        // The server refuses an investment account without it.
        offBudget: false,
      },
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

  describe('an investment account and an on-budget account', () => {
    // The server's list says what kind of account each bank account is.
    function server(type: string) {
      return vi
        .spyOn(requests, 'post')
        .mockImplementation(async url =>
          String(url).endsWith('/accounts')
            ? [{ ...serverAccount, type, actualAccountId: null }]
            : { ...serverAccount, type },
        );
    }
    const mapped = (request: ReturnType<typeof server>) =>
      request.mock.calls.filter(([url]) => String(url).endsWith('/map'));

    it.each([
      ['map', () => mapAccount],
      ['preview', () => previewAccount],
    ] as const)(
      'refuses to %s an investment account into an on-budget account',
      async (_case, handler) => {
        const request = server('investment');
        expect(
          await handler()({
            id: 'canonical-checking',
            actualAccountId: 'acct-open',
            importStartDate: null,
          }),
        ).toEqual({ error: 'investment-needs-off-budget' });
        // Nothing reached the server but the read of its list.
        expect(request.mock.calls.map(([url]) => url)).toEqual([
          getServer()?.FINANCIAL_SERVER + '/accounts',
        ]);
      },
    );

    it('maps an investment account into an off-budget account', async () => {
      await db.insertAccount({
        id: 'acct-tracking',
        name: 'Brokerage',
        offbudget: 1,
      });
      const request = server('investment');
      expect(
        await mapAccount({
          id: 'canonical-checking',
          actualAccountId: 'acct-tracking',
          importStartDate: null,
        }),
      ).toEqual({ data: { ...serverAccount, type: 'investment' } });
      expect(mapped(request)).toHaveLength(1);
    });

    it.each(['bank', 'credit_card'])(
      'still maps a %s account into an on-budget account',
      async type => {
        const request = server(type);
        expect(
          await mapAccount({
            id: 'canonical-checking',
            actualAccountId: 'acct-open',
            importStartDate: null,
          }),
        ).toEqual({ data: { ...serverAccount, type } });
        expect(mapped(request)).toHaveLength(1);
      },
    );
  });

  it('passes on the owner\'s "This is a different account", naming the account it looks like, to the preview and the mapping', async () => {
    const request = vi.spyOn(requests, 'post').mockResolvedValue(serverAccount);
    await mapAccount({
      id: 'canonical-checking',
      actualAccountId: 'acct-open',
      importStartDate: null,
      confirmDistinct: 'canonical-savings',
    });
    await app.handlers['financial-account-map-new']({
      id: 'canonical-checking',
      name: 'Fixture checking',
      importStartDate: null,
      confirmDistinct: 'canonical-savings',
    });
    request.mockResolvedValue({
      upserts: [],
      openings: [],
      deletions: [],
      transfers: [],
      walletRows: [],
      revision: 'ab',
    });
    await previewAccount({
      id: 'canonical-checking',
      actualAccountId: 'acct-open',
      importStartDate: null,
      confirmDistinct: 'canonical-savings',
    });
    const sent = request.mock.calls
      .filter(([url]) => /\/(map|preview)$/.test(String(url)))
      .map(([url, body]) => [String(url).split('/').pop(), body]);
    expect(sent).toEqual([
      [
        'map',
        expect.objectContaining({ confirmDistinct: 'canonical-savings' }),
      ],
      [
        'map',
        expect.objectContaining({ confirmDistinct: 'canonical-savings' }),
      ],
      [
        'preview',
        expect.objectContaining({ confirmDistinct: 'canonical-savings' }),
      ],
    ]);
  });

  it('asks the server what mapping to a budget account would plan', async () => {
    const preview = {
      upserts: [],
      openings: [],
      deletions: [],
      transfers: [],
      walletRows: [],
      revision: 'ab',
    };
    const request = vi.spyOn(requests, 'post').mockResolvedValue(preview);
    expect(
      await previewAccount({
        id: 'canonical/checking',
        actualAccountId: 'acct-open',
        importStartDate: '2026-11-01',
      }),
    ).toEqual({
      data: {
        ...preview,
        summary: { rows: 0, pending: 0, months: [], opening: null },
        overlaps: [],
        bankSync: false,
        already: [],
        alsoHere: [],
        ownRowsOutside: 0,
        balances: {
          bank: null,
          account: 0,
          adds: 0,
          follows: 0,
          amountsChanged: 0,
          pending: 0,
        },
        openingWaits: false,
        openingHere: false,
        openingHeld: false,
      },
    });
    expect(request).toHaveBeenCalledWith(
      getServer()?.FINANCIAL_SERVER + '/accounts/canonical%2Fchecking/preview',
      {
        actualAccountId: 'acct-open',
        importStartDate: '2026-11-01',
        budgetCurrency: 'USD',
      },
      {
        'X-ACTUAL-TOKEN': 'test-token',
        'X-Actual-File-Id': 'financial-budget',
      },
    );
  });

  it('previews a new budget account under an ID no account here has', async () => {
    const request = vi.spyOn(requests, 'post').mockResolvedValue({
      upserts: [],
      openings: [],
      deletions: [],
      transfers: [],
      walletRows: [],
      revision: 'ab',
    });
    await previewAccount({
      id: 'canonical-checking',
      actualAccountId: null,
      importStartDate: null,
    });
    const [, body] = request.mock.calls[0];
    const { actualAccountId } = body as { actualAccountId: string };
    expect(typeof actualAccountId).toBe('string');
    expect(await db.getAccount(actualAccountId)).toBeFalsy();
  });

  it.each([
    ['an account that does not exist', 'acct-missing', 'account-not-found'],
    ['a closed account', 'acct-closed', 'account-closed'],
  ])(
    'refuses to preview %s without calling the server',
    async (_case, actualAccountId, error) => {
      const request = vi.spyOn(requests, 'post');
      expect(
        await previewAccount({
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

// W2.3 slice 1, milestone 2 (plans/w2-3-history.md).
describe('financial account history preview and adoption', () => {
  const previewAccount = app.handlers['financial-account-preview'];
  const mapAccount = app.handlers['financial-account-map'];
  const planned = {
    account: 'acct-open',
    date: '2026-11-06',
    amount: -4500,
    imported_id: 'big-money:b',
    imported_payee: 'Bank b',
    pending: false,
  };
  const preview = {
    upserts: [
      { canonicalId: 'b', actualTransactionId: null, transaction: planned },
    ],
    openings: [],
    deletions: [],
    transfers: [],
    walletRows: [],
    revision: 'f'.repeat(64),
  };
  // A promise the test settles when it chooses.
  function gate() {
    const opener: { open?: () => void } = {};
    const mapGate = new Promise<void>(resolve => {
      opener.open = resolve;
    });
    return { mapGate, open: () => opener.open?.() };
  }
  let calls: Array<[string, unknown]>;
  // The server: the bank account is not mapped until /map; /map answers
  // `mapResult` (an account, or a PostError to throw), after `mapGate`.
  // After the map, /plan holds the previewed row for the account.
  // `lostResponse` maps (or, with 'not-applied', does not) and then loses
  // the answer; `accountsFail` makes reading the mappings fail, always or
  // once a map was sent; `mapped` is the mapping the server starts with.
  function fakeServer(
    mapResult: unknown = null,
    {
      unmapResult = null,
      mapGate = Promise.resolve(),
      lostResponse,
      accountsFail,
      mapped,
    }: {
      unmapResult?: unknown;
      mapGate?: Promise<void>;
      lostResponse?: 'applied' | 'not-applied';
      accountsFail?: 'always' | 'after-map';
      mapped?: { actualAccountId: string; importStartDate: string | null };
    } = {},
  ) {
    calls = [];
    let mappedTo: string | null = mapped?.actualAccountId ?? null;
    let startDate: string | null = mapped
      ? mapped.importStartDate
      : serverAccount.importStartDate;
    let mapSent = false;
    vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
      const path = String(url).slice(
        String(getServer()?.FINANCIAL_SERVER).length,
      );
      calls.push([path, body]);
      if (path === '/accounts') {
        if (
          accountsFail === 'always' ||
          (accountsFail === 'after-map' && mapSent)
        ) {
          throw new PostError('network-failure');
        }
        return [
          {
            ...serverAccount,
            actualAccountId: mappedTo,
            importStartDate: startDate,
          },
        ];
      }
      if (path.endsWith('/preview')) return preview;
      if (path === '/plan') {
        return { upserts: preview.upserts, deletions: [], excluded: [] };
      }
      if (path.endsWith('/unmap')) {
        if (unmapResult instanceof Error) throw unmapResult;
        mappedTo = null;
        return { ...serverAccount, actualAccountId: null };
      }
      await mapGate;
      mapSent = true;
      if (mapResult instanceof Error) throw mapResult;
      if (lostResponse !== 'not-applied') {
        ({ actualAccountId: mappedTo, importStartDate: startDate } = body as {
          actualAccountId: string;
          importStartDate: string | null;
        });
      }
      if (lostResponse) throw new PostError('network-failure');
      return {
        ...serverAccount,
        actualAccountId: (body as { actualAccountId: string }).actualAccountId,
      };
    });
  }
  async function fileRow() {
    return db.insertTransaction({
      account: 'acct-open',
      date: '2026-11-05',
      amount: -4500,
      imported_id: 'ofx-1',
      notes: 'mine',
    });
  }
  async function importedIdOf(id: string) {
    return (
      await db.first<{ imported_id: string | null }>(
        'SELECT imported_id FROM v_transactions_internal WHERE id = ?',
        [id],
      )
    )?.imported_id;
  }

  it('previews the rows, their months and the overlap with rows already in the account', async () => {
    fakeServer();
    const id = await fileRow();
    const result = await previewAccount({
      id: 'canonical-checking',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
    });
    expect(result).toEqual({
      data: {
        ...preview,
        summary: {
          rows: 1,
          pending: 0,
          months: [{ month: '2026-11', rows: 1, inflow: 0, outflow: -4500 }],
          opening: null,
        },
        overlaps: [
          {
            kind: 'adopt',
            transaction: planned,
            rows: [
              {
                id,
                date: '2026-11-05',
                amount: -4500,
                payee: null,
                importedId: 'ofx-1',
                split: false,
                pending: false,
              },
            ],
          },
        ],
        bankSync: false,
        already: [],
        alsoHere: [],
        // The file row is the overlap, so nothing of the user's own is
        // outside it.
        ownRowsOutside: 0,
        balances: {
          bank: null,
          account: -4500,
          adds: -4500,
          follows: 0,
          amountsChanged: 0,
          pending: 0,
        },
        openingWaits: false,
        openingHere: false,
        openingHeld: false,
      },
    });
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('shows no overlap for a planned row the budget already holds in another account', async () => {
    fakeServer();
    await fileRow();
    await db.insertAccount({ id: 'acct-moved', name: 'Moved' });
    await db.insertTransaction({
      account: 'acct-moved',
      date: '2026-11-06',
      amount: -4500,
      imported_id: 'big-money:b',
    });
    expect(
      await previewAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
      }),
    ).toMatchObject({ data: { overlaps: [] } });
  });

  it("says when the budget account is on Actual's own bank sync", async () => {
    fakeServer();
    db.runQuery(
      "UPDATE accounts SET account_sync_source = 'simpleFin' WHERE id = ?",
      ['acct-open'],
    );
    const result = await previewAccount({
      id: 'canonical-checking',
      actualAccountId: 'acct-open',
      importStartDate: null,
    });
    expect(result).toMatchObject({ data: { bankSync: true } });
  });

  it('maps with the preview revision, then adopts the chosen rows', async () => {
    fakeServer();
    const id = await fileRow();
    const result = await mapAccount({
      id: 'canonical-checking',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      adopt: [{ importedId: 'big-money:b', rowId: id }],
    });
    expect(result).toMatchObject({
      data: {
        actualAccountId: 'acct-open',
        adoption: { adopted: ['big-money:b'], skipped: [] },
      },
    });
    expect(calls.find(([path]) => path.endsWith('/map'))?.[1]).toEqual({
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      offBudget: false,
      previewRevision: preview.revision,
      budgetCurrency: 'USD',
    });
    expect(await importedIdOf(id)).toBe('big-money:b');
  });

  it('adopts nothing when the server refuses a changed preview', async () => {
    fakeServer(new PostError('financial-preview-changed'));
    const id = await fileRow();
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-preview-changed' });
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('moves back when the adoption after a move cannot be written', async () => {
    fakeServer();
    await db.insertAccount({ id: 'acct-before', name: 'Before' });
    const id = await fileRow();
    vi.spyOn(db, 'updateTransaction').mockRejectedValue(new Error('disk'));
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        moveFrom: 'acct-before',
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-adoption-failed' });
    const maps = calls.filter(([path]) => path.endsWith('/map'));
    expect(maps.map(([, body]) => body)).toEqual([
      {
        actualAccountId: 'acct-open',
        importStartDate: null,
        offBudget: false,
        previewRevision: preview.revision,
        budgetCurrency: 'USD',
        moveFrom: 'acct-before',
      },
      // Back where it was, with the start date it had.
      {
        actualAccountId: 'acct-before',
        importStartDate: '2026-11-01',
        moveFrom: 'acct-open',
        offBudget: false,
      },
    ]);
    expect(calls.some(([path]) => path.endsWith('/unmap'))).toBe(false);
  });

  it('undoes the mapping when the adoption cannot be written', async () => {
    fakeServer();
    const id = await fileRow();
    vi.spyOn(db, 'updateTransaction').mockRejectedValue(new Error('disk'));
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-adoption-failed' });
    expect(calls.map(([path]) => path)).toEqual([
      '/accounts',
      '/accounts/canonical-checking/map',
      '/plan',
      '/accounts/canonical-checking/unmap',
    ]);
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('undoes the mapping when a chosen row changed since the preview, and says so', async () => {
    fakeServer();
    const id = await fileRow();
    await db.updateTransaction({ id, amount: -4700 });
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-adoption-changed' });
    expect(calls.map(([path]) => path).slice(-1)).toEqual([
      '/accounts/canonical-checking/unmap',
    ]);
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('says so when the mapping cannot be undone after a failed adoption', async () => {
    fakeServer(null, { unmapResult: new PostError('network-failure') });
    const id = await fileRow();
    await db.updateTransaction({ id, amount: -4700 });
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-adoption-not-undone' });
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('refuses to adopt when the mapping before cannot be read, and maps nothing', async () => {
    fakeServer(null, { accountsFail: 'always' });
    const id = await fileRow();
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'network-failure' });
    expect(calls.some(([path]) => path.endsWith('/map'))).toBe(false);
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('finishes the adoption when the answer to a map the server made is lost', async () => {
    fakeServer(null, { lostResponse: 'applied' });
    const id = await fileRow();
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toMatchObject({
      data: {
        actualAccountId: 'acct-open',
        adoption: { adopted: ['big-money:b'], skipped: [] },
      },
    });
    expect(await importedIdOf(id)).toBe('big-money:b');
  });

  it('undoes a map the server made when its answer is lost and a chosen row changed', async () => {
    fakeServer(null, { lostResponse: 'applied' });
    const id = await fileRow();
    await db.updateTransaction({ id, amount: -4700 });
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-adoption-changed' });
    expect(calls.map(([path]) => path).slice(-1)).toEqual([
      '/accounts/canonical-checking/unmap',
    ]);
  });

  it('returns the lost answer when the server did not make the map', async () => {
    fakeServer(null, { lostResponse: 'not-applied' });
    const id = await fileRow();
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'network-failure' });
    expect(calls.some(([path]) => path.endsWith('/unmap'))).toBe(false);
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('returns the lost answer when the server kept an older start date for the same account', async () => {
    fakeServer(null, {
      lostResponse: 'not-applied',
      mapped: { actualAccountId: 'acct-open', importStartDate: '2026-11-10' },
    });
    const id = await fileRow();
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: '2026-11-01',
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'network-failure' });
    expect(calls.map(([path]) => path).slice(-1)).toEqual(['/accounts']);
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('says the mapping may be half done when a lost answer cannot be checked', async () => {
    fakeServer(null, { lostResponse: 'applied', accountsFail: 'after-map' });
    const id = await fileRow();
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-adoption-not-undone' });
    expect(await importedIdOf(id)).toBe('ofx-1');
  });

  it('lets a sync run again after a failed adoption', async () => {
    fakeServer();
    vi.spyOn(requests, 'getJSON').mockResolvedValue([]);
    const id = await fileRow();
    await db.updateTransaction({ id, amount: -4700 });
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-adoption-changed' });
    expect(await app.handlers['financial-sync']()).toEqual({
      data: expect.anything(),
    });
  });

  it('holds the sync off from the map until the adoption is written', async () => {
    const { mapGate, open } = gate();
    fakeServer(null, { mapGate });
    const id = await fileRow();
    const mapping = mapAccount({
      id: 'canonical-checking',
      actualAccountId: 'acct-open',
      importStartDate: null,
      previewRevision: preview.revision,
      adopt: [{ importedId: 'big-money:b', rowId: id }],
    });
    await vi.waitFor(() =>
      expect(calls.some(([path]) => path.endsWith('/map'))).toBe(true),
    );
    expect(await app.handlers['financial-sync']()).toEqual({
      error: 'financial-sync-in-progress',
    });
    open();
    expect(await mapping).toMatchObject({
      data: { adoption: { adopted: ['big-money:b'], skipped: [] } },
    });
    expect(await importedIdOf(id)).toBe('big-money:b');
  });

  it('does not map to adopt while a sync runs', async () => {
    const { mapGate, open } = gate();
    fakeServer(null, { mapGate });
    const id = await fileRow();
    // The sync waits at the bank refresh, holding the lock.
    vi.spyOn(requests, 'getJSON').mockImplementation(async () => {
      await mapGate;
      return [];
    });
    const syncing = app.handlers['financial-sync']();
    expect(
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-open',
        importStartDate: null,
        previewRevision: preview.revision,
        adopt: [{ importedId: 'big-money:b', rowId: id }],
      }),
    ).toEqual({ error: 'financial-sync-in-progress' });
    open();
    await syncing;
    expect(calls.some(([path]) => path.endsWith('/map'))).toBe(false);
    expect(await importedIdOf(id)).toBe('ofx-1');
  });
});

describe('replacing a re-linked bank account in the budget', () => {
  const previewAccount = app.handlers['financial-account-preview'];
  const mapAccount = app.handlers['financial-account-map'];
  const undoReplacement = app.handlers['financial-account-replace-undo'];
  const syncLedger = app.handlers['financial-sync'];
  const planned = (id: string, date: string, amount: number) => ({
    account: 'acct-open',
    date,
    amount,
    imported_id: `big-money:${id}`,
    imported_payee: `Bank ${id}`,
    pending: false,
  });
  let calls: Array<[string, unknown]>;
  // The server, with each link's mapping as it holds it: the old link fills
  // the budget account until a replacement. /preview with `replaces`
  // answers the new link's rows and the old link's rows here; /map moves
  // the mapping as the server would (refusing a stale one), or answers
  // `mapAnswer`; /plan answers `plan`. `opening` gives both links an
  // opening, the old one's at that row; `lost` loses /map's answer after
  // the server did, or did not, apply it; `accountsFail` fails /accounts.
  type Server = {
    mapping: Record<string, string | null>;
    mapAnswer: unknown;
    lost?: 'applied' | 'not-applied';
    accountsFail: boolean;
    plan: LedgerPlan;
  };
  function fakeServer(
    old: Array<{ canonicalId: string; actualTransactionId: string }>,
    mapAnswer: unknown = null,
    {
      opening,
      lost,
      undo = 'exact',
    }: {
      opening?: string;
      lost?: 'applied' | 'not-applied';
      undo?: 'exact' | 'start-date';
    } = {},
  ): Server {
    calls = [];
    const server: Server = {
      mapping: { 'old-account': 'acct-open', 'new-account': null },
      mapAnswer,
      lost,
      accountsFail: false,
      plan: { upserts: [], deletions: [], excluded: [] },
    };
    vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
      const path = String(url).slice(
        String(getServer()?.FINANCIAL_SERVER).length,
      );
      calls.push([path, body]);
      if (path === '/accounts') {
        if (server.accountsFail) throw new PostError('network-failure');
        return Object.entries(server.mapping).map(([id, actualAccountId]) => ({
          ...serverAccount,
          id,
          actualAccountId,
        }));
      }
      if (path === '/plan') return server.plan;
      if (path === '/acknowledge') return {};
      if (path.endsWith('/preview')) {
        return {
          upserts: [
            {
              canonicalId: 'new-rent',
              actualTransactionId: null,
              transaction: planned('new-rent', '2026-11-03', -120000),
            },
            {
              canonicalId: 'new-fee',
              actualTransactionId: null,
              transaction: planned('new-fee', '2026-11-09', -300),
            },
          ],
          openings: opening
            ? [
                {
                  financialAccountId: 'new-account',
                  actualTransactionId: null,
                  transaction: planned('new-opening', '2026-11-01', 50000),
                },
              ]
            : [],
          deletions: [],
          transfers: [],
          walletRows: [],
          revision: 'r'.repeat(64),
          ...((body as { replaces?: string }).replaces
            ? { replaced: { rows: old, opening: opening ?? null, undo } }
            : {}),
        };
      }
      if (server.mapAnswer instanceof Error) throw server.mapAnswer;
      const id = decodeURIComponent(path.split('/')[2]);
      const { actualAccountId, replaces } = body as {
        actualAccountId: string;
        replaces?: string;
      };
      if (
        replaces !== undefined &&
        server.mapping[replaces] !== actualAccountId
      ) {
        throw new PostError('financial-replace-mismatch');
      }
      if (server.lost !== 'not-applied') {
        if (replaces !== undefined) server.mapping[replaces] = null;
        server.mapping[id] = actualAccountId;
      }
      if (server.lost) throw new PostError('network-failure');
      return { ...serverAccount, id, actualAccountId };
    });
    return server;
  }
  async function seedOld() {
    const rent = await db.insertTransaction({
      account: 'acct-open',
      date: '2026-11-03',
      amount: -120000,
      imported_id: 'big-money:old-rent',
      notes: 'November rent',
    });
    const kept = await db.insertTransaction({
      account: 'acct-open',
      date: '2026-11-20',
      amount: -999,
      imported_id: 'big-money:old-kept',
    });
    return {
      rent,
      kept,
      old: [
        { canonicalId: 'old-rent', actualTransactionId: rent },
        { canonicalId: 'old-kept', actualTransactionId: kept },
      ],
    };
  }
  async function rows() {
    return db.all<Record<string, unknown>>(
      "SELECT * FROM v_transactions_internal WHERE account = 'acct-open' ORDER BY id",
    );
  }
  async function previewed() {
    const result = await previewAccount({
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      replaces: 'old-account',
    });
    if (!('data' in result)) throw new Error(result.error);
    return result.data;
  }

  it("previews the old link's rows the new one takes over and the ones it keeps, and counts only the rest as added", async () => {
    const { rent, kept, old } = await seedOld();
    fakeServer(old);
    const preview = await previewed();
    expect(calls.find(([path]) => path.endsWith('/preview'))?.[1]).toEqual(
      expect.objectContaining({ replaces: 'old-account' }),
    );
    expect(preview.replacement).toEqual({
      replaces: 'old-account',
      adopt: [{ importedId: 'big-money:new-rent', rowId: rent }],
      choose: [],
      kept: [kept],
      opening: null,
      undo: 'exact',
    });
    // Only the fee is new: the rent is the old row, taken over.
    expect(preview.summary.rows).toBe(1);
    expect(preview.overlaps).toEqual([]);
  });

  it('says when the undo will put back only the start date', async () => {
    const { old } = await seedOld();
    fakeServer(old, null, { undo: 'start-date' });
    expect((await previewed()).replacement?.undo).toBe('start-date');
  });

  it('writes the new import IDs and maps in the replacement, sending what it took over', async () => {
    const { rent, old } = await seedOld();
    fakeServer(old);
    const preview = await previewed();
    const before = await rows();
    const result = await mapAccount({
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      replaces: 'old-account',
      replacement: { adopt: preview.replacement?.adopt ?? [], opening: null },
    });
    expect(result).toEqual({
      data: expect.objectContaining({ id: 'new-account' }),
    });
    expect(calls.filter(([path]) => path.endsWith('/map'))).toEqual([
      [
        '/accounts/new-account/map',
        {
          actualAccountId: 'acct-open',
          importStartDate: '2026-11-01',
          offBudget: false,
          previewRevision: preview.revision,
          budgetCurrency: 'USD',
          replaces: 'old-account',
          adopt: [{ canonicalId: 'new-rent', actualTransactionId: rent }],
        },
      ],
    ]);
    const after = await rows();
    expect(after.find(row => row.id === rent)).toEqual({
      ...before.find(row => row.id === rent),
      imported_id: 'big-money:new-rent',
    });
  });

  it('puts the rows back when the server refuses the replacement', async () => {
    const { old } = await seedOld();
    fakeServer(old, new PostError('financial-preview-changed'));
    const preview = await previewed();
    const before = await rows();
    const result = await mapAccount({
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      replaces: 'old-account',
      replacement: { adopt: preview.replacement?.adopt ?? [], opening: null },
    });
    expect(result).toEqual({ error: 'financial-preview-changed' });
    expect(await rows()).toEqual(before);
    // Nothing to undo.
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      error: 'financial-replacement-not-found',
    });
  });

  it('maps nothing when a row changed since the preview', async () => {
    const { rent, old } = await seedOld();
    fakeServer(old);
    const preview = await previewed();
    await db.deleteTransaction({ id: rent });
    const result = await mapAccount({
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      replaces: 'old-account',
      replacement: { adopt: preview.replacement?.adopt ?? [], opening: null },
    });
    expect(result).toEqual({ error: 'financial-adoption-changed' });
    expect(calls.filter(([path]) => path.endsWith('/map'))).toEqual([]);
  });

  it("takes over the old link's opening row for the new link's opening", async () => {
    const { old } = await seedOld();
    const openingRow = await db.insertTransaction({
      account: 'acct-open',
      date: '2026-10-31',
      amount: 50000,
      imported_id: 'big-money:opening:old-account',
      starting_balance_flag: true,
    });
    fakeServer(old, null, { opening: openingRow });
    const preview = await previewed();
    expect(preview.replacement?.opening).toBe(openingRow);
    // No second Starting Balance is counted.
    expect(preview.summary.opening).toBeNull();
    await mapAccount({
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      replaces: 'old-account',
      replacement: {
        adopt: preview.replacement?.adopt ?? [],
        opening: preview.replacement?.opening ?? null,
      },
    });
    expect(calls.find(([path]) => path.endsWith('/map'))?.[1]).toEqual(
      expect.objectContaining({ adoptOpening: openingRow }),
    );
  });

  it.each([
    ['keeps the rows when the server replaced', 'applied' as const],
    ['puts the rows back when it did not', 'not-applied' as const],
  ])('after a lost answer, %s', async (_, lost) => {
    const { rent, old } = await seedOld();
    fakeServer(old, null, { lost });
    const preview = await previewed();
    const result = await mapAccount({
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      replaces: 'old-account',
      replacement: { adopt: preview.replacement?.adopt ?? [], opening: null },
    });
    const row = (await rows()).find(r => r.id === rent);
    if (lost === 'applied') {
      expect(result).toEqual({
        data: expect.objectContaining({ id: 'new-account' }),
      });
      expect(row?.imported_id).toBe('big-money:new-rent');
    } else {
      expect(result).toEqual({ error: 'network-failure' });
      expect(row?.imported_id).toBe('big-money:old-rent');
    }
  });

  it('undoes the replacement on the server and in the budget, exactly', async () => {
    const { old } = await seedOld();
    fakeServer(old);
    const preview = await previewed();
    const before = await rows();
    await mapAccount({
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      replaces: 'old-account',
      replacement: { adopt: preview.replacement?.adopt ?? [], opening: null },
    });
    calls = [];
    const undone = await undoReplacement({ actualAccountId: 'acct-open' });
    expect(undone).toEqual({ data: expect.anything() });
    // The old link maps back, replacing the new one.
    expect(calls.filter(([path]) => path.endsWith('/map'))).toEqual([
      [
        '/accounts/old-account/map',
        {
          actualAccountId: 'acct-open',
          importStartDate: null,
          offBudget: false,
          replaces: 'new-account',
        },
      ],
    ]);
    expect(await rows()).toEqual(before);
  });

  // The replacement as far as the budget write: what a device killed
  // before the server call, or before its answer, leaves.
  async function writtenOnly(rent: string) {
    await writeReplacement('acct-open', {
      replaces: 'old-account',
      account: 'new-account',
      adopt: [{ importedId: 'big-money:new-rent', rowId: rent }],
      opening: null,
    });
  }
  function replaceArgs(preview: {
    revision: string;
    replacement?: { adopt: Array<{ importedId: string; rowId: string }> };
  }) {
    return {
      id: 'new-account',
      actualAccountId: 'acct-open',
      importStartDate: '2026-11-01',
      previewRevision: preview.revision,
      replaces: 'old-account',
      replacement: { adopt: preview.replacement?.adopt ?? [], opening: null },
    };
  }
  // Fails `db.updateTransaction` from its `from`th call on, until restored.
  function failWritesFrom(from: number) {
    const original = db.updateTransaction;
    let call = 0;
    return vi.spyOn(db, 'updateTransaction').mockImplementation(async t => {
      call += 1;
      if (call >= from) throw new Error('disk');
      return original(t);
    });
  }

  it.each([
    ['the next sync', async () => syncLedger({ refresh: false })],
    ['an undo', async () => undoReplacement({ actualAccountId: 'acct-open' })],
  ])(
    'puts the rows back when the server never got the replacement, found by %s',
    async (_, recover) => {
      const { rent, old } = await seedOld();
      fakeServer(old);
      const before = await rows();
      await writtenOnly(rent);
      await recover();
      expect(await rows()).toEqual(before);
      expect(await readReplacement('acct-open')).toBeNull();
    },
  );

  it('replaces again after a replacement the server never got', async () => {
    const { rent, old } = await seedOld();
    fakeServer(old);
    await writtenOnly(rent);
    const preview = await previewed();
    expect(await mapAccount(replaceArgs(preview))).toEqual({
      data: expect.objectContaining({ id: 'new-account' }),
    });
    expect((await rows()).find(r => r.id === rent)?.imported_id).toBe(
      'big-money:new-rent',
    );
  });

  it('keeps a replacement the server made before the device stopped, and can still undo it', async () => {
    const { rent, old } = await seedOld();
    const server = fakeServer(old);
    const before = await rows();
    await writtenOnly(rent);
    server.mapping = { 'old-account': null, 'new-account': 'acct-open' };
    await syncLedger({ refresh: false });
    expect(await readReplacement('acct-open')).toMatchObject({
      phase: 'server-confirmed',
    });
    expect((await rows()).find(r => r.id === rent)?.imported_id).toBe(
      'big-money:new-rent',
    );
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      data: expect.anything(),
    });
    expect(await rows()).toEqual(before);
  });

  it('leaves an unresolved replacement as it is while the server cannot be read', async () => {
    const { rent, old } = await seedOld();
    const server = fakeServer(old);
    await writtenOnly(rent);
    const written = await rows();
    server.accountsFail = true;
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      error: 'financial-replacement-unresolved',
    });
    await syncLedger({ refresh: false });
    expect(await rows()).toEqual(written);
    expect(await readReplacement('acct-open')).toMatchObject({
      phase: 'budget-written',
    });
  });

  it('says so when the rows cannot be put back after a refusal, and the next sync puts them back', async () => {
    const { old } = await seedOld();
    const server = fakeServer(old, new PostError('financial-preview-changed'));
    const preview = await previewed();
    const before = await rows();
    // The write's one row succeeds; the revert fails.
    const failing = failWritesFrom(2);
    expect(await mapAccount(replaceArgs(preview))).toEqual({
      error: 'financial-adoption-not-undone',
    });
    failing.mockRestore();
    server.mapAnswer = null;
    await syncLedger({ refresh: false });
    expect(await rows()).toEqual(before);
    expect(await readReplacement('acct-open')).toBeNull();
  });

  it('finishes an undo whose budget step failed, without asking the server again', async () => {
    const { old } = await seedOld();
    fakeServer(old);
    const preview = await previewed();
    const before = await rows();
    await mapAccount(replaceArgs(preview));
    const failing = failWritesFrom(1);
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      error: 'financial-undo-not-finished',
    });
    failing.mockRestore();
    calls = [];
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      data: expect.objectContaining({ id: 'old-account' }),
    });
    expect(calls.filter(([path]) => path.endsWith('/map'))).toEqual([]);
    expect(await rows()).toEqual(before);
  });

  it('finishes an undo whose answer was lost while the server could not be read', async () => {
    const { old } = await seedOld();
    const server = fakeServer(old);
    const preview = await previewed();
    const before = await rows();
    await mapAccount(replaceArgs(preview));
    server.lost = 'applied';
    server.accountsFail = true;
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      error: 'financial-undo-not-finished',
    });
    server.lost = undefined;
    server.accountsFail = false;
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      data: expect.objectContaining({ id: 'old-account' }),
    });
    expect(await rows()).toEqual(before);
  });

  it('forgets the undo at the first sync that writes a new row of the new link, not at one that acknowledges the taken-over rows', async () => {
    const { rent, old } = await seedOld();
    const server = fakeServer(old);
    const preview = await previewed();
    await mapAccount(replaceArgs(preview));
    // The taken-over rent, found by its import ID and acknowledged again
    // (a server that has not recorded it says no row): the undo stays.
    server.plan = {
      upserts: [
        {
          canonicalId: 'new-rent',
          actualTransactionId: null,
          transaction: planned('new-rent', '2026-11-03', -120000),
        },
      ],
      deletions: [],
      excluded: [],
    };
    await syncLedger({ refresh: false });
    expect(
      calls.filter(([path]) => path === '/acknowledge').map(([, body]) => body),
    ).toEqual([
      expect.objectContaining({
        transactions: [{ canonicalId: 'new-rent', actualTransactionId: rent }],
      }),
    ]);
    expect(await readReplacement('acct-open')).not.toBeNull();
    // The fee is new: written, and the undo goes with the server's.
    server.plan = {
      upserts: [
        ...server.plan.upserts,
        {
          canonicalId: 'new-fee',
          actualTransactionId: null,
          transaction: planned('new-fee', '2026-11-09', -300),
        },
      ],
      deletions: [],
      excluded: [],
    };
    await syncLedger({ refresh: false });
    expect(await readReplacement('acct-open')).toBeNull();
  });

  it('refuses a taken-over row whose new import ID is not a Big Money one, and writes nothing', async () => {
    const { rent, old } = await seedOld();
    fakeServer(old);
    const preview = await previewed();
    const before = await rows();
    expect(
      await mapAccount({
        ...replaceArgs(preview),
        replacement: {
          adopt: [{ importedId: 'ofx-9', rowId: rent }],
          opening: null,
        },
      }),
    ).toEqual({ error: 'invalid-financial-adoption' });
    expect(await rows()).toEqual(before);
    expect(calls.filter(([path]) => path.endsWith('/map'))).toEqual([]);
  });

  // Runs `work` as device B: another CRDT node, and B's own local table,
  // which never holds A's records (the table does not sync, and a file
  // leaving A drops it); the synced rows are shared.
  async function asDeviceB(work: () => Promise<unknown>) {
    const nodeA = getClock().timestamp.node();
    const tableA = db.runQuery<{
      account: string;
      node: string;
      record: string;
    }>('SELECT account, node, record FROM big_money_replacements', [], true);
    db.runQuery('DELETE FROM big_money_replacements');
    getClock().timestamp.setNode('ffffffffffffffff');
    try {
      await work();
    } finally {
      getClock().timestamp.setNode(nodeA);
      db.runQuery('DELETE FROM big_money_replacements');
      for (const { account, node, record } of tableA) {
        db.runQuery(
          'INSERT INTO big_money_replacements (account, node, record) VALUES (?, ?, ?)',
          [account, node, record],
        );
      }
    }
  }

  it("leaves another device's half-done replacement alone, so only the device that made it settles it", async () => {
    const { rent, old } = await seedOld();
    const server = fakeServer(old);
    await writtenOnly(rent);
    const written = await rows();
    // Device B syncs while A's /map is still in flight, so the new link
    // is not mapped yet.
    await asDeviceB(async () => {
      await syncLedger({ refresh: false });
      expect(await rows()).toEqual(written);
      expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
        error: 'financial-replacement-not-found',
      });
    });
    // A's /map lands; A settles its own.
    server.mapping = { 'old-account': null, 'new-account': 'acct-open' };
    await syncLedger({ refresh: false });
    expect(await rows()).toEqual(written);
    expect(await readReplacement('acct-open')).toMatchObject({
      phase: 'server-confirmed',
    });
  });

  it("leaves another device's record alone when its own sync writes to the account", async () => {
    const { old } = await seedOld();
    const server = fakeServer(old);
    await mapAccount(replaceArgs(await previewed()));
    server.plan = {
      upserts: [
        {
          canonicalId: 'new-fee',
          actualTransactionId: null,
          transaction: planned('new-fee', '2026-11-09', -300),
        },
      ],
      deletions: [],
      excluded: [],
    };
    await asDeviceB(() => syncLedger({ refresh: false }));
    // A learns from the server that its undo ended.
    expect(await readReplacement('acct-open')).not.toBeNull();
  });

  // Fails the budget's batches from the `from`th one on, where they apply
  // their writes (after the steps inside them ran), until restored.
  function failBatchesFrom(from: number) {
    const original = db.transaction;
    let call = 0;
    return vi.spyOn(db, 'transaction').mockImplementation((fn, options) => {
      call += 1;
      if (call >= from) throw new Error('apply');
      return original(fn, options);
    });
  }

  it("keeps the record when the undo's budget writes fail to apply, and finishes on retry", async () => {
    const { old } = await seedOld();
    fakeServer(old);
    const before = await rows();
    await mapAccount(replaceArgs(await previewed()));
    const failing = failBatchesFrom(1);
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      error: 'financial-undo-not-finished',
    });
    failing.mockRestore();
    expect(await readReplacement('acct-open')).not.toBeNull();
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      data: expect.objectContaining({ id: 'old-account' }),
    });
    expect(await rows()).toEqual(before);
  });

  it('keeps the record when putting the rows back after a refusal fails to apply, and the next sync puts them back', async () => {
    const { old } = await seedOld();
    const server = fakeServer(old, new PostError('financial-preview-changed'));
    const preview = await previewed();
    const before = await rows();
    // The write's batch applies; the revert's does not.
    const failing = failBatchesFrom(2);
    expect(await mapAccount(replaceArgs(preview))).toEqual({
      error: 'financial-adoption-not-undone',
    });
    failing.mockRestore();
    expect(await readReplacement('acct-open')).toMatchObject({
      phase: 'budget-written',
    });
    server.mapAnswer = null;
    await syncLedger({ refresh: false });
    expect(await rows()).toEqual(before);
    expect(await readReplacement('acct-open')).toBeNull();
  });

  it.each([
    ['puts back the rows of its own half-done replacement', 'budget-written'],
    [
      'drops its own confirmed replacement, whose undo is gone',
      'server-confirmed',
    ],
  ])(
    'after this device got a new node (a reset or download), %s',
    async (_, phase) => {
      const { rent, old } = await seedOld();
      fakeServer(old);
      const before = await rows();
      const node = getClock().timestamp.node();
      getClock().timestamp.setNode('eeeeeeeeeeeeeeee');
      try {
        await writtenOnly(rent);
        if (phase === 'server-confirmed') {
          await replacement.confirmReplacement('acct-open');
        }
      } finally {
        getClock().timestamp.setNode(node);
      }
      const written = await rows();
      await syncLedger({ refresh: false });
      // The server never mapped the new link: a half-done one is put back.
      expect(await rows()).toEqual(
        phase === 'budget-written' ? before : written,
      );
      expect(
        db.runQuery('SELECT account FROM big_money_replacements', [], true),
      ).toEqual([]);
    },
  );

  it.each([
    ['a new replacement', 'map'],
    ['an undo', 'undo'],
  ])(
    'after a new node, settles its own half-done replacement before %s, with no sync between',
    async (_, step) => {
      const { rent, old } = await seedOld();
      fakeServer(old);
      const before = await rows();
      const node = getClock().timestamp.node();
      getClock().timestamp.setNode('eeeeeeeeeeeeeeee');
      try {
        await writtenOnly(rent);
      } finally {
        getClock().timestamp.setNode(node);
      }
      if (step === 'map') {
        // The server never got the first one: its rows go back, and the
        // new one takes over the rent again from its old import ID.
        const preview = await previewed();
        expect(await mapAccount(replaceArgs(preview))).toEqual({
          data: expect.objectContaining({ id: 'new-account' }),
        });
        expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual(
          { data: expect.objectContaining({ id: 'old-account' }) },
        );
      } else {
        expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual(
          { error: 'financial-replacement-not-found' },
        );
      }
      expect(await rows()).toEqual(before);
    },
  );

  it('keeps the record out of the synced data', async () => {
    const { old } = await seedOld();
    fakeServer(old);
    await mapAccount(replaceArgs(await previewed()));
    expect(await readReplacement('acct-open')).not.toBeNull();
    expect(
      await db.all(
        "SELECT id FROM preferences WHERE id LIKE 'big-money-replacement%'",
      ),
    ).toEqual([]);
    expect(
      await db.all(
        "SELECT row FROM messages_crdt WHERE row LIKE '%replacement%'",
      ),
    ).toEqual([]);
  });

  it('offers no undo for an account above the row limit, and keeps none once the server replaced', async () => {
    const { rent, old } = await seedOld();
    fakeServer(old);
    const limit = REPLACEMENT_LIMITS.undoRows;
    REPLACEMENT_LIMITS.undoRows = 0;
    try {
      const preview = await previewed();
      expect(preview.replacement?.undo).toBe('none');
      expect(await mapAccount(replaceArgs(preview))).toEqual({
        data: expect.objectContaining({ id: 'new-account' }),
      });
      expect((await rows()).find(r => r.id === rent)?.imported_id).toBe(
        'big-money:new-rent',
      );
      expect(await readReplacement('acct-open')).toBeNull();
      calls = [];
      expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
        error: 'financial-replacement-not-found',
      });
      expect(calls.filter(([path]) => path.endsWith('/map'))).toEqual([]);
    } finally {
      REPLACEMENT_LIMITS.undoRows = limit;
    }
  });

  it('keeps the undo the preview promised at exactly the row limit', async () => {
    const { old } = await seedOld();
    fakeServer(old);
    const limit = REPLACEMENT_LIMITS.undoRows;
    // The preview takes over one row: the rent.
    REPLACEMENT_LIMITS.undoRows = 1;
    try {
      const preview = await previewed();
      expect(preview.replacement?.undo).toBe('exact');
      await mapAccount(replaceArgs(preview));
      expect(await readReplacement('acct-open')).toMatchObject({
        keepsUndo: true,
        phase: 'server-confirmed',
      });
    } finally {
      REPLACEMENT_LIMITS.undoRows = limit;
    }
  });

  it('counts a sync as acknowledged when forgetting an ended undo fails', async () => {
    const { old } = await seedOld();
    const server = fakeServer(old);
    await mapAccount(replaceArgs(await previewed()));
    server.plan = {
      upserts: [
        {
          canonicalId: 'new-fee',
          actualTransactionId: null,
          transaction: planned('new-fee', '2026-11-09', -300),
        },
      ],
      deletions: [],
      excluded: [],
    };
    vi.spyOn(replacement, 'endReplacementsWrittenBy').mockRejectedValue(
      new Error('disk'),
    );
    expect(await syncLedger({ refresh: false })).toEqual({
      data: expect.anything(),
    });
  });

  it('keeps the replacement when the server says the undo expired, and forgets the undo', async () => {
    const { old } = await seedOld();
    const server = fakeServer(old);
    const preview = await previewed();
    await mapAccount(replaceArgs(preview));
    const replaced = await rows();
    server.mapAnswer = new PostError('financial-undo-expired');
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      error: 'financial-undo-expired',
    });
    expect(await rows()).toEqual(replaced);
    expect(await undoReplacement({ actualAccountId: 'acct-open' })).toEqual({
      error: 'financial-replacement-not-found',
    });
  });
});

describe('financial account mapping changes', () => {
  const unmap = app.handlers['financial-account-unmap'];
  const mapNew = app.handlers['financial-account-map-new'];

  it('unmaps an account through the server for this budget', async () => {
    const request = vi
      .spyOn(requests, 'post')
      .mockResolvedValue({ ...serverAccount, actualAccountId: null });
    expect(await unmap({ id: 'canonical/checking' })).toEqual({
      data: { ...serverAccount, actualAccountId: null },
    });
    expect(request).toHaveBeenCalledWith(
      getServer()?.FINANCIAL_SERVER + '/accounts/canonical%2Fchecking/unmap',
      {},
      expect.objectContaining({ 'X-Actual-File-Id': 'financial-budget' }),
    );
  });

  describe('adding an account by itself', () => {
    // The server: one undecided account with one bank transaction.
    function fakeServer({ losesAnswer = false } = {}) {
      const sent: string[] = [];
      let mappedTo: string | null = null;
      vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
        const path = String(url).split('/').pop() ?? '';
        sent.push(path);
        if (path === 'accounts') {
          return [{ ...serverAccount, actualAccountId: mappedTo }];
        }
        if (path === 'preview') {
          return {
            upserts: [{ transaction: { imported_id: 'big-money:one' } }],
            openings: [],
          };
        }
        if (path === 'map') {
          mappedTo = (body as { actualAccountId: string }).actualAccountId;
          expect(body).toMatchObject({ onlyUndecided: true });
          if (losesAnswer) throw new PostError('network-failure');
        }
        return { ...serverAccount, actualAccountId: mappedTo };
      });
      return sent;
    }
    const add = () =>
      mapNew({
        id: 'canonical-checking',
        name: 'Added By Itself',
        importStartDate: null,
        onlyUndecided: true,
      });
    const made = async () =>
      (await db.getAccounts()).filter(a => a.name === 'Added By Itself');

    it('makes the budget account', async () => {
      fakeServer();
      expect(await add()).toHaveProperty('data');
      expect(await made()).toHaveLength(1);
    });

    it('makes it too when the answer of the server was lost', async () => {
      fakeServer({ losesAnswer: true });
      expect(await add()).toHaveProperty('data');
      expect(await made()).toHaveLength(1);
    });

    it('leaves out one that filled this budget before, its rows deleted or not', async () => {
      const id = await db.insertTransaction({
        account: 'acct-open',
        date: '2026-11-05',
        amount: -4500,
        imported_id: 'big-money:one',
      });
      await db.deleteTransaction({ id });
      const sent = fakeServer();
      expect(await add()).toEqual({ error: 'financial-account-decided' });
      expect(sent).toEqual(['preview', 'unmap']);
      expect(await made()).toEqual([]);
    });
  });

  describe('the kept bank balance', () => {
    beforeEach(async () => {
      await db.insertAccount({ id: 'acct-other', name: 'Savings' });
      await saveBankBalances([
        {
          account: 'acct-open',
          bankBalance: 50000,
          asOf: '2026-11-12T10:00:00.000Z',
          unavailable: [],
        },
        {
          account: 'acct-other',
          bankBalance: 7000,
          asOf: '2026-11-12T10:00:00.000Z',
          unavailable: [],
        },
      ]);
    });
    // The server: the bank account is mapped to Checking until a change.
    function fakeServer() {
      return vi
        .spyOn(requests, 'post')
        .mockImplementation(async (url, body) => {
          const path = String(url).slice(
            String(getServer()?.FINANCIAL_SERVER).length,
          );
          if (path === '/accounts') return [serverAccount];
          if (path.endsWith('/unmap')) {
            return { ...serverAccount, actualAccountId: null };
          }
          return {
            ...serverAccount,
            actualAccountId: (body as { actualAccountId: string })
              .actualAccountId,
          };
        });
    }
    async function balanceCurrent(id: string) {
      return (
        await db.first<{ balance_current: number | null }>(
          'SELECT balance_current FROM accounts WHERE id = ?',
          [id],
        )
      )?.balance_current;
    }

    it('is forgotten for the account a bank account is unmapped from', async () => {
      fakeServer();
      await unmap({ id: 'canonical-checking' });

      expect(await readBankBalanceCheck('acct-open')).toBeNull();
      expect(await balanceCurrent('acct-open')).toBeNull();
      // Another account's check is not touched.
      expect(await readBankBalanceCheck('acct-other')).toMatchObject({
        bankBalance: 7000,
      });
    });

    it('is forgotten for both accounts when a bank account moves to another', async () => {
      const request = fakeServer();
      await mapAccount({
        id: 'canonical-checking',
        actualAccountId: 'acct-other',
        importStartDate: null,
        moveFrom: 'acct-open',
      });
      // One server call moves it.
      expect(request).toHaveBeenCalledWith(
        getServer()?.FINANCIAL_SERVER + '/accounts/canonical-checking/map',
        {
          actualAccountId: 'acct-other',
          importStartDate: null,
          offBudget: false,
          moveFrom: 'acct-open',
        },
        expect.anything(),
      );

      expect(await readBankBalanceCheck('acct-open')).toBeNull();
      expect(await readBankBalanceCheck('acct-other')).toBeNull();
      expect(await balanceCurrent('acct-other')).toBeNull();
    });

    it('is kept when the server refuses the change', async () => {
      vi.spyOn(requests, 'post').mockImplementation(async url => {
        if (String(url).endsWith('/accounts')) return [serverAccount];
        throw new PostError('financial-account-not-found');
      });
      await unmap({ id: 'canonical-checking' });

      expect(await readBankBalanceCheck('acct-open')).toMatchObject({
        bankBalance: 50000,
      });
    });
  });

  it('creates a budget account with no starting balance once the server has mapped it', async () => {
    const request = vi
      .spyOn(requests, 'post')
      .mockImplementation(async (_url, body) => ({
        ...serverAccount,
        actualAccountId: (body as { actualAccountId: string }).actualAccountId,
      }));
    const result = await mapNew({
      id: 'canonical-checking',
      name: 'Fixture checking',
      importStartDate: '2026-11-01',
    });
    if (!('data' in result)) throw new Error('expected data');
    const created = await db.getAccount(result.data.actualAccountId ?? '');
    if (!created) throw new Error('expected the new account');
    expect(created).toMatchObject({
      name: 'Fixture checking',
      offbudget: 0,
      closed: 0,
    });
    expect(
      await db.all('SELECT * FROM transactions WHERE acct = ?', [created.id]),
    ).toEqual([]);
    expect(request).toHaveBeenCalledWith(
      getServer()?.FINANCIAL_SERVER + '/accounts/canonical-checking/map',
      {
        actualAccountId: result.data.actualAccountId,
        importStartDate: '2026-11-01',
        // Made off budget if it is an investment account.
        offBudget: true,
      },
      expect.anything(),
    );
  });

  it.each([
    ['investment', 1],
    ['loan', 1],
    ['credit_card', 0],
  ] as const)(
    'creates a new account for a %s bank account with offbudget %s',
    async (type, offbudget) => {
      vi.spyOn(requests, 'post').mockImplementation(async (_url, body) => ({
        ...serverAccount,
        type,
        actualAccountId: (body as { actualAccountId: string }).actualAccountId,
      }));
      const result = await mapNew({
        id: 'canonical-checking',
        name: 'Fixture',
        importStartDate: null,
      });
      if (!('data' in result)) throw new Error('expected data');
      expect(
        await db.getAccount(result.data.actualAccountId ?? ''),
      ).toMatchObject({ offbudget });
    },
  );

  it('creates no budget account when the server refuses the mapping', async () => {
    vi.spyOn(requests, 'post').mockRejectedValue(
      new PostError('financial-account-already-mapped'),
    );
    const before = await db.all('SELECT id FROM accounts');
    expect(
      await mapNew({
        id: 'canonical-checking',
        name: 'Fixture checking',
        importStartDate: null,
      }),
    ).toEqual({ error: 'financial-account-already-mapped' });
    expect(await db.all('SELECT id FROM accounts')).toEqual(before);
  });

  it('removes the server mapping again when the budget account cannot be created', async () => {
    const request = vi
      .spyOn(requests, 'post')
      .mockResolvedValue({ ...serverAccount, actualAccountId: 'unused' });
    vi.spyOn(db, 'insertAccount').mockRejectedValue(new Error('disk full'));
    await expect(
      mapNew({
        id: 'canonical-checking',
        name: 'Fixture',
        importStartDate: null,
      }),
    ).rejects.toThrow('disk full');
    expect(
      request.mock.calls.map(([url]) => String(url).split('/').pop()),
    ).toEqual(['accounts', 'map', 'unmap']);
  });

  it('moves into a new budget account in one server call, and moves back when the account cannot be created', async () => {
    const bodies: unknown[] = [];
    vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
      if (String(url).endsWith('/accounts')) {
        return [{ ...serverAccount, importStartDate: '2026-10-01' }];
      }
      bodies.push(body);
      return {
        ...serverAccount,
        actualAccountId: (body as { actualAccountId: string }).actualAccountId,
      };
    });
    vi.spyOn(db, 'insertAccount').mockRejectedValue(new Error('disk full'));
    await expect(
      mapNew({
        id: 'canonical-checking',
        name: 'Fixture',
        importStartDate: null,
        moveFrom: 'acct-open',
      }),
    ).rejects.toThrow('disk full');
    const [moved, back] = bodies as Array<{ actualAccountId: string }>;
    expect(moved).toEqual({
      actualAccountId: expect.any(String),
      importStartDate: null,
      offBudget: true,
      moveFrom: 'acct-open',
    });
    expect(back).toEqual({
      actualAccountId: 'acct-open',
      importStartDate: '2026-10-01',
      moveFrom: moved.actualAccountId,
      offBudget: false,
    });
    expect(bodies).toHaveLength(2);
  });

  it('refuses to move into a new budget account when the mapping it would move back to cannot be read', async () => {
    const request = vi.spyOn(requests, 'post').mockImplementation(async url => {
      if (String(url).endsWith('/accounts')) {
        throw new PostError('network-failure');
      }
      return serverAccount;
    });
    expect(
      await mapNew({
        id: 'canonical-checking',
        name: 'Fixture',
        importStartDate: null,
        moveFrom: 'acct-open',
      }),
    ).toEqual({ error: 'network-failure' });
    expect(
      request.mock.calls.map(([url]) => String(url).split('/').pop()),
    ).toEqual(['accounts']);
    expect(
      await db.all('SELECT id FROM accounts WHERE name = ?', ['Fixture']),
    ).toEqual([]);
  });

  it('refuses a blank name without calling the server', async () => {
    const request = vi.spyOn(requests, 'post');
    expect(
      await mapNew({
        id: 'canonical-checking',
        name: '  ',
        importStartDate: null,
      }),
    ).toEqual({ error: 'invalid-account-name' });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('financial sync handler', () => {
  const sync = app.handlers['financial-sync'];
  const plan: LedgerPlan = {
    upserts: [
      {
        canonicalId: 'canonical-grocer',
        actualTransactionId: null,
        transaction: {
          account: 'acct-open',
          date: '2026-11-05',
          amount: -1234,
          imported_id: 'big-money:canonical-grocer',
          imported_payee: 'Fixture Grocer',
          pending: true,
        },
      },
    ],
    deletions: [],
    excluded: [
      { canonicalId: 'canonical-unmapped', reason: 'unmapped-account' },
    ],
  };
  const headers = {
    'X-ACTUAL-TOKEN': 'test-token',
    'X-Actual-File-Id': 'financial-budget',
  };

  type Route = (body: unknown) => unknown;
  // A stand-in sync server: each route answers or throws its PostError.
  function server(routes: Record<string, Route> = {}) {
    const config = getServer();
    if (!config) throw new Error('no server configured in tests');
    const calls: Array<{ path: string; body: unknown }> = [];
    const defaults: Record<string, Route> = {
      [config.PLAID_SERVER + '/items/item-a/transactions']: () => ({}),
      [config.PLAID_SERVER + '/items/item-b/transactions']: () => ({}),
      [config.FINANCIAL_SERVER + '/plan']: () => plan,
      [config.FINANCIAL_SERVER + '/acknowledge']: () => null,
    };
    const all = { ...defaults, ...routes };
    vi.spyOn(requests, 'getJSON').mockImplementation(async url => {
      calls.push({ path: String(url), body: undefined });
      const route = all[String(url)] ?? defaultItems;
      return route(undefined);
    });
    vi.spyOn(requests, 'post').mockImplementation(async (url, body, sent) => {
      expect(sent).toEqual(headers);
      calls.push({ path: String(url), body });
      const route = all[String(url)];
      if (!route) throw new PostError('not-found');
      return route(body);
    });
    function path(suffix: string) {
      return calls.filter(call => call.path.endsWith(suffix));
    }
    return { calls, path, config };
  }
  const defaultItems: Route = () => [{ id: 'item-a' }, { id: 'item-b' }];
  function refuse(reason: string): Route {
    return () => {
      throw new PostError(reason);
    };
  }

  async function budgetRows() {
    return db.all<{
      id: string;
      amount: number;
      imported_id: string;
      pending: number;
      cleared: number;
    }>(
      'SELECT id, amount, imported_id, pending, cleared FROM v_transactions_internal WHERE tombstone = 0',
    );
  }

  it('refreshes each connection, writes the plan to the budget and acknowledges the row it wrote', async () => {
    const fake = server();
    const events = vi.spyOn(connection, 'send');
    const result = await sync();
    // Open transaction lists refresh on this event.
    expect(events).toHaveBeenCalledWith('sync-event', {
      type: 'success',
      tables: ['transactions', 'accounts'],
    });

    expect(fake.path('/items/item-a/transactions')).toHaveLength(1);
    expect(fake.path('/items/item-b/transactions')).toHaveLength(1);
    expect(fake.path('/plan')).toEqual([
      expect.objectContaining({ body: { budgetCurrency: 'USD' } }),
    ]);
    // Refreshing happens before the plan is read.
    const order = fake.calls.map(call => call.path.split('/').pop());
    expect(order.indexOf('plan')).toBeGreaterThan(
      order.lastIndexOf('transactions'),
    );

    const rows = await budgetRows();
    expect(rows).toEqual([
      expect.objectContaining({
        amount: -1234,
        imported_id: 'big-money:canonical-grocer',
        pending: 1,
        cleared: 0,
      }),
    ]);
    expect(fake.path('/acknowledge')).toEqual([
      expect.objectContaining({
        body: {
          transactions: [
            {
              canonicalId: 'canonical-grocer',
              actualTransactionId: rows[0].id,
            },
          ],
          removals: [],
        },
      }),
    ]);
    expect(result).toEqual({
      data: {
        refresh: { configured: true, refreshed: 2, failed: [] },
        ledger: {
          added: 1,
          addedIds: [expect.any(String)],
          merged: 0,
          updated: 0,
          transfers: { linked: 0, unlinked: 0, undoneByUser: 0, held: [] },
          // Nor refunds.
          refunds: { applied: 0, followed: 0, unapplied: 0, held: [] },
          walletRows: { added: 0, updated: 0, removed: 0, held: [] },
          removed: 0,
          held: [],
          excluded: 1,
          // This server's plan carries no openings or balances.
          openings: { added: 0, updated: 0, held: [] },
          valuations: { added: 0, updated: 0, held: [] },
          balances: [],
        },
      },
    });
  });

  it.each([
    [
      'Plaid is not configured',
      { items: refuse('plaid-not-configured') },
      { configured: false, refreshed: 0, failed: [] },
    ],
    [
      'the connections cannot be listed',
      { items: refuse('network-failure') },
      {
        configured: true,
        refreshed: 0,
        failed: [{ itemId: null, error: 'network-failure' }],
      },
    ],
    [
      'one connection fails to refresh',
      { itemB: refuse('plaid-provider-error') },
      {
        configured: true,
        refreshed: 1,
        failed: [{ itemId: 'item-b', error: 'plaid-provider-error' }],
      },
    ],
  ])(
    'still applies the stored plan when %s',
    async (_case, overrides, refresh) => {
      const config = getServer();
      if (!config) throw new Error('no server configured in tests');
      const routes: Record<string, Route> = {};
      if ('items' in overrides) {
        routes[config.PLAID_SERVER + '/items'] = overrides.items;
      }
      if ('itemB' in overrides) {
        routes[config.PLAID_SERVER + '/items/item-b/transactions'] =
          overrides.itemB;
      }
      server(routes);
      const result = await sync();
      expect(result).toEqual({
        data: expect.objectContaining({ refresh }),
      });
      expect(await budgetRows()).toHaveLength(1);
    },
  );

  it('writes nothing when the plan cannot be read', async () => {
    const config = getServer();
    const fake = server({
      [config?.FINANCIAL_SERVER + '/plan']: refuse('plaid-not-configured'),
    });
    expect(await sync()).toEqual({ error: 'plaid-not-configured' });
    expect(await budgetRows()).toEqual([]);
    expect(fake.path('/acknowledge')).toEqual([]);
  });

  it('reports a failed acknowledgement, and the next sync acknowledges the same row without a duplicate', async () => {
    const config = getServer();
    server({
      [config?.FINANCIAL_SERVER + '/acknowledge']: refuse('network-failure'),
    });
    expect(await sync()).toEqual({ error: 'financial-sync-incomplete' });
    const [written] = await budgetRows();
    expect(written).toBeDefined();

    vi.restoreAllMocks();
    vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
    const fake = server();
    expect(await sync()).toEqual({
      data: expect.objectContaining({
        ledger: expect.objectContaining({ added: 0 }),
      }),
    });
    expect(await budgetRows()).toEqual([written]);
    expect(fake.path('/acknowledge')).toEqual([
      expect.objectContaining({
        body: {
          transactions: [
            {
              canonicalId: 'canonical-grocer',
              actualTransactionId: written.id,
            },
          ],
          removals: [],
        },
      }),
    ]);
  });

  it('runs one sync at a time', async () => {
    const fake = server();
    const [first, second] = await Promise.all([sync(), sync()]);
    expect(first).toEqual({ data: expect.anything() });
    expect(second).toEqual({ error: 'financial-sync-in-progress' });
    expect(fake.path('/plan')).toHaveLength(1);
    expect(await budgetRows()).toHaveLength(1);
    // The guard is released afterwards.
    expect(await sync()).toEqual({ data: expect.anything() });
  });

  it('does not call the server for a signed-out user', async () => {
    const fake = server();
    vi.mocked(asyncStorage.getItem).mockResolvedValue(undefined);
    expect(await sync()).toEqual({ error: 'unauthorized' });
    expect(fake.calls).toEqual([]);
  });
});

describe('transfer review handlers', () => {
  const review = app.handlers['financial-transfers-review'];
  const decide = app.handlers['financial-transfer-decide'];
  const combine = app.handlers['financial-transfer-combine'];

  function side(id: string, account: string) {
    return {
      canonicalId: id,
      actualTransactionId: null,
      importedId: `big-money:${id}`,
      account,
    };
  }
  function entry(
    matchId: string,
    out: [string, string],
    inflow: [string, string],
    patch: Partial<TransferReviewEntry> = {},
  ): TransferReviewEntry {
    return {
      matchId,
      revision: 1,
      status: 'proposed',
      decidedBy: 'automatic',
      signals: [],
      unique: true,
      out: side(...out),
      in: side(...inflow),
      linkedHere: false,
      linkedAt: null,
      ...patch,
    };
  }
  // The plan the server answers after a decision: the two rows, and the
  // match listed as a transfer or an unlink.
  function planOf(
    rows: Array<[string, string, string, number]>,
    listed: { transfers?: unknown[]; unlinks?: unknown[] },
  ) {
    return {
      upserts: rows.map(([id, row, account, amount]) => ({
        canonicalId: id,
        actualTransactionId: row,
        transaction: {
          account,
          date: '2026-11-10',
          amount,
          imported_id: `big-money:${id}`,
          imported_payee: 'Fixture transfer',
          pending: false,
        },
      })),
      deletions: [],
      excluded: [],
      transfers: listed.transfers ?? [],
      unlinks: listed.unlinks ?? [],
    };
  }
  async function stateOf(id: string) {
    return db.first<{ transfer_id: string | null; category: string | null }>(
      'SELECT transfer_id, category FROM v_transactions_internal WHERE id = ?',
      [id],
    );
  }
  async function bankRow(id: string, account: string, amount: number) {
    return db.insertTransaction({
      account,
      date: '2026-11-10',
      amount,
      imported_id: `big-money:${id}`,
      imported_payee: 'Fixture transfer',
    });
  }
  // A stand-in financial server: each route answers or throws its PostError.
  function server(routes: Record<string, (body: unknown) => unknown>) {
    const config = getServer();
    if (!config) throw new Error('no server configured in tests');
    const calls: Array<{ path: string; body: unknown }> = [];
    vi.spyOn(requests, 'getJSON').mockImplementation(async url => {
      calls.push({ path: String(url), body: undefined });
      return [];
    });
    vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
      calls.push({ path: String(url), body });
      const route = routes[String(url).replace(config.FINANCIAL_SERVER, '')];
      if (!route) throw new PostError('not-found');
      return route(body);
    });
    return calls;
  }

  beforeEach(async () => {
    await db.insertAccount({ id: 'acct-savings', name: 'Savings' });
    await db.insertPayee({
      id: 'to-open',
      name: '',
      transfer_acct: 'acct-open',
    });
    await db.insertPayee({
      id: 'to-savings',
      name: '',
      transfer_acct: 'acct-savings',
    });
    await db.insertCategoryGroup({ id: 'group', name: 'Group' });
    await db.insertCategory({
      id: 'dining',
      name: 'Dining',
      cat_group: 'group',
    });
  });

  it('says for each entry what the budget holds: a proposal, a link, a held link, one account', async () => {
    await bankRow('p-out', 'acct-open', -100);
    await bankRow('p-in', 'acct-savings', 100);
    await bankRow('h-out', 'acct-open', -200);
    const categorized = await bankRow('h-in', 'acct-savings', 200);
    await db.updateTransaction({ id: categorized, category: 'dining' });
    await bankRow('w-out', 'acct-open', -300);
    await bankRow('w-in', 'acct-savings', 300);
    await bankRow('s-out', 'acct-open', -400);
    await bankRow('s-in', 'acct-open', 400);
    // Within one account too, but a side is reconciled, or split: deleting
    // or categorizing both would change what the user settled.
    const reconciled = await bankRow('r-out', 'acct-open', -600);
    await db.updateTransaction({ id: reconciled, reconciled: true });
    await bankRow('r-in', 'acct-open', 600);
    await bankRow('x-out', 'acct-open', -700);
    const split = await bankRow('x-in', 'acct-open', 700);
    await db.updateTransaction({ id: split, is_parent: true });
    // Its inflow is not in the budget yet.
    await bankRow('m-out', 'acct-open', -500);
    server({
      '/transfers': () => [
        entry('proposed', ['p-out', 'acct-open'], ['p-in', 'acct-savings']),
        entry('held', ['h-out', 'acct-open'], ['h-in', 'acct-savings'], {
          status: 'linked',
        }),
        entry('waiting', ['w-out', 'acct-open'], ['w-in', 'acct-savings'], {
          status: 'linked',
          linkedHere: true,
        }),
        entry('one-account', ['s-out', 'acct-open'], ['s-in', 'acct-open']),
        entry('one-reconciled', ['r-out', 'acct-open'], ['r-in', 'acct-open']),
        entry('one-split', ['x-out', 'acct-open'], ['x-in', 'acct-open']),
        entry('missing', ['m-out', 'acct-open'], ['m-in', 'acct-savings']),
      ],
    });

    const result = await review();

    if (!('data' in result)) throw new Error(result.error);
    expect(
      result.data.map(item => [item.entry.matchId, item.state, item.in.amount]),
    ).toEqual([
      ['proposed', { kind: 'proposed' }, 100],
      ['held', { kind: 'held', reason: 'categorized' }, 200],
      ['waiting', { kind: 'held', reason: 'link-on-its-way' }, 300],
      ['one-account', { kind: 'same-account' }, 400],
      ['one-reconciled', { kind: 'held', reason: 'reconciled' }, 600],
      ['one-split', { kind: 'held', reason: 'split' }, 700],
    ]);
  });

  it('records a decision, then links the rows from the new plan without refreshing banks', async () => {
    const out = await bankRow('out', 'acct-open', -100);
    const inflow = await bankRow('in', 'acct-savings', 100);
    const linked = {
      ...entry('match', ['out', 'acct-open'], ['in', 'acct-savings']),
      status: 'linked',
      decidedBy: 'user',
      revision: 2,
      linkedAt: null,
    };
    const calls = server({
      '/transfers/decide': () => ({
        id: 'match',
        status: 'linked',
        revision: 2,
      }),
      '/plan': () => ({
        upserts: (
          [
            ['out', out, 'acct-open', -100],
            ['in', inflow, 'acct-savings', 100],
          ] as const
        ).map(([id, row, account, amount]) => ({
          canonicalId: id,
          actualTransactionId: row,
          transaction: {
            account,
            date: '2026-11-10',
            amount,
            imported_id: `big-money:${id}`,
            imported_payee: 'Fixture transfer',
            pending: false,
          },
        })),
        deletions: [],
        excluded: [],
        transfers: [linked],
        unlinks: [],
      }),
      '/acknowledge': () => null,
    });

    const result = await decide({
      matchId: 'match',
      revision: 1,
      decision: { kind: 'link' },
    });

    expect(result).toEqual({ data: { revision: 2, applied: true } });
    expect(calls.find(c => c.path.endsWith('/transfers/decide'))?.body).toEqual(
      {
        matchId: 'match',
        revision: 1,
        decision: { kind: 'link' },
      },
    );
    expect(calls.some(c => c.path.includes('/items'))).toBe(false);
    const row = await db.first<{ transfer_id: string | null }>(
      'SELECT transfer_id FROM v_transactions_internal WHERE id = ?',
      [out],
    );
    expect(row?.transfer_id).toBe(inflow);
  });

  it("returns the server's refusal and changes nothing in the budget", async () => {
    await bankRow('out', 'acct-open', -100);
    await bankRow('in', 'acct-open', 100);
    const calls = server({
      '/transfers': () => [
        entry('match', ['out', 'acct-open'], ['in', 'acct-open']),
      ],
      '/transfers/decide': () => {
        throw new PostError('financial-transfer-changed');
      },
    });

    expect(
      await decide({
        matchId: 'match',
        revision: 1,
        decision: { kind: 'reject' },
      }),
    ).toEqual({ error: 'financial-transfer-changed' });
    expect(
      await combine({
        matchId: 'match',
        revision: 1,
        action: { kind: 'delete' },
      }),
    ).toEqual({ error: 'financial-transfer-changed' });

    expect(calls.some(c => c.path.endsWith('/plan'))).toBe(false);
    expect(
      await db.all(
        'SELECT id FROM v_transactions_internal WHERE tombstone = 0',
      ),
    ).toHaveLength(2);
  });

  it.each([
    [
      'gives both rows one category',
      { kind: 'categorize', category: 'dining' },
    ],
    ['deletes both rows', { kind: 'delete' }],
  ] as const)(
    'for a transfer within one budget account, %s and decides the match',
    async (_case, action) => {
      const out = await bankRow('out', 'acct-open', -100);
      const inflow = await bankRow('in', 'acct-open', 100);
      const calls = server({
        '/transfers': () => [
          entry('match', ['out', 'acct-open'], ['in', 'acct-open']),
        ],
        '/transfers/decide': () => ({ id: 'match', revision: 2 }),
      });

      expect(await combine({ matchId: 'match', revision: 1, action })).toEqual({
        data: null,
      });

      expect(
        calls.find(c => c.path.endsWith('/transfers/decide'))?.body,
      ).toEqual({ matchId: 'match', revision: 1, decision: { kind: 'link' } });
      const rows = await db.all<{ category: string | null; tombstone: number }>(
        'SELECT category, tombstone FROM v_transactions_internal WHERE id IN (?, ?)',
        [out, inflow],
      );
      expect(rows).toEqual(
        action.kind === 'delete'
          ? [
              { category: null, tombstone: 1 },
              { category: null, tombstone: 1 },
            ]
          : [
              { category: 'dining', tombstone: 0 },
              { category: 'dining', tombstone: 0 },
            ],
      );
    },
  );

  it('undoes "Link anyway": unlinks the rows and gives back the category they had', async () => {
    const out = await bankRow('out', 'acct-open', -100);
    const inflow = await bankRow('in', 'acct-savings', 100);
    await db.updateTransaction({ id: inflow, category: 'dining' });
    const rows: Array<[string, string, string, number]> = [
      ['out', out, 'acct-open', -100],
      ['in', inflow, 'acct-savings', 100],
    ];
    const listed = (revision: number, decidedBy: string) => ({
      ...entry('match', ['out', 'acct-open'], ['in', 'acct-savings']),
      status: 'linked',
      decidedBy,
      revision,
    });
    let answer = planOf(rows, { transfers: [listed(2, 'user')] });
    const calls = server({
      '/transfers/decide': () => ({ id: 'match', revision: 2 }),
      '/plan': () => answer,
      '/acknowledge': () => null,
    });
    // "Link anyway" on the held automatic link.
    await decide({ matchId: 'match', revision: 1, decision: { kind: 'link' } });
    expect(await stateOf(inflow)).toEqual({ transfer_id: out, category: null });

    // Undo: the server puts back the automatic link, at a new revision.
    answer = planOf(rows, { transfers: [listed(3, 'automatic')] });
    await decide({
      matchId: 'match',
      revision: 2,
      decision: { kind: 'restore', status: 'linked', decidedBy: 'automatic' },
    });

    expect(await stateOf(inflow)).toEqual({
      transfer_id: null,
      category: 'dining',
    });
    expect(await stateOf(out)).toMatchObject({ transfer_id: null });
    // Reported, so the server knows the budget holds no link at revision 3.
    const reports = calls
      .filter(c => c.path.endsWith('/acknowledge'))
      .flatMap(c => (c.body as { transfers?: unknown[] }).transfers ?? []);
    expect(reports).toContainEqual({
      matchId: 'match',
      revision: 3,
      outcome: 'unlinked',
    });
    server({
      '/transfers': () => [
        entry('match', ['out', 'acct-open'], ['in', 'acct-savings'], {
          status: 'linked',
          revision: 3,
        }),
      ],
    });
    const result = await review();
    if (!('data' in result)) throw new Error(result.error);
    expect(result.data.map(item => item.state)).toEqual([
      { kind: 'held', reason: 'categorized' },
    ]);
  });

  it('keeps "Link anyway" through Undo when a side was reconciled since', async () => {
    const out = await bankRow('out', 'acct-open', -100);
    const inflow = await bankRow('in', 'acct-savings', 100);
    await db.updateTransaction({ id: inflow, category: 'dining' });
    const rows: Array<[string, string, string, number]> = [
      ['out', out, 'acct-open', -100],
      ['in', inflow, 'acct-savings', 100],
    ];
    const listed = (revision: number, decidedBy: string) => ({
      ...entry('match', ['out', 'acct-open'], ['in', 'acct-savings']),
      status: 'linked',
      decidedBy,
      revision,
    });
    let answer = planOf(rows, { transfers: [listed(2, 'user')] });
    server({
      '/transfers/decide': () => ({ id: 'match', revision: 2 }),
      '/plan': () => answer,
      '/acknowledge': () => null,
    });
    await decide({ matchId: 'match', revision: 1, decision: { kind: 'link' } });
    await db.updateTransaction({ id: inflow, reconciled: true });

    answer = planOf(rows, { transfers: [listed(3, 'automatic')] });
    await decide({
      matchId: 'match',
      revision: 2,
      decision: { kind: 'restore', status: 'linked', decidedBy: 'automatic' },
    });

    expect(await stateOf(inflow)).toEqual({ transfer_id: out, category: null });
  });

  it.each([
    ['in two budget accounts', 'acct-savings', false],
    ['with a reconciled side', 'acct-open', true],
  ] as const)(
    'does not combine a pair %s, whatever the screen asked',
    async (_case, inAccount, reconcile) => {
      const out = await bankRow('out', 'acct-open', -100);
      await bankRow('in', inAccount, 100);
      if (reconcile) {
        await db.updateTransaction({ id: out, reconciled: true });
      }
      const calls = server({
        '/transfers': () => [
          entry('match', ['out', 'acct-open'], ['in', inAccount]),
        ],
        '/transfers/decide': () => ({ id: 'match', revision: 2 }),
      });

      expect(
        await combine({
          matchId: 'match',
          revision: 1,
          action: { kind: 'delete' },
        }),
      ).toEqual({ error: 'financial-transfer-not-one-account' });
      expect(calls.some(c => c.path.endsWith('/transfers/decide'))).toBe(false);
      expect(
        await db.all(
          'SELECT id FROM v_transactions_internal WHERE tombstone = 0',
        ),
      ).toHaveLength(2);
    },
  );

  it('says so when the match cannot be put back after the budget change fails', async () => {
    await bankRow('out', 'acct-open', -100);
    await bankRow('in', 'acct-open', 100);
    server({
      '/transfers': () => [
        entry('match', ['out', 'acct-open'], ['in', 'acct-open']),
      ],
      '/transfers/decide': body => {
        if (
          (body as { decision: { kind: string } }).decision.kind === 'restore'
        ) {
          throw new PostError('network-failure');
        }
        return { id: 'match', revision: 2 };
      },
    });
    vi.spyOn(db, 'deleteTransaction').mockRejectedValue(new Error('disk full'));

    expect(
      await combine({
        matchId: 'match',
        revision: 1,
        action: { kind: 'delete' },
      }),
    ).toEqual({ error: 'financial-transfer-restore-failed' });
  });

  it('puts the match back as it was when the budget change fails', async () => {
    await bankRow('out', 'acct-open', -100);
    await bankRow('in', 'acct-open', 100);
    const calls = server({
      '/transfers': () => [
        entry('match', ['out', 'acct-open'], ['in', 'acct-open']),
      ],
      '/transfers/decide': () => ({ id: 'match', revision: 2 }),
    });
    vi.spyOn(db, 'deleteTransaction').mockRejectedValue(new Error('disk full'));

    expect(
      await combine({
        matchId: 'match',
        revision: 1,
        action: { kind: 'delete' },
      }),
    ).toEqual({ error: 'financial-transfer-combine-failed' });

    expect(
      calls.filter(c => c.path.endsWith('/transfers/decide')).map(c => c.body),
    ).toEqual([
      { matchId: 'match', revision: 1, decision: { kind: 'link' } },
      {
        matchId: 'match',
        revision: 2,
        decision: {
          kind: 'restore',
          status: 'proposed',
          decidedBy: 'automatic',
        },
      },
    ]);
  });
});

describe('refund review handlers', () => {
  const review = app.handlers['financial-refunds-review'];
  const decide = app.handlers['financial-refund-decide'];
  const candidates = app.handlers['financial-refund-candidates'];
  const pick = app.handlers['financial-refund-pick'];
  const undo = app.handlers['financial-refund-undo'];

  function side(id: string, account = 'acct-open') {
    return {
      canonicalId: id,
      actualTransactionId: null,
      importedId: `big-money:${id}`,
      account,
    };
  }
  function entry(
    matchId: string,
    purchase: string,
    inflow: string,
    patch: Partial<RefundReviewEntry> = {},
  ): RefundReviewEntry {
    return {
      matchId,
      revision: 1,
      kind: 'refund',
      status: 'proposed',
      decidedBy: 'automatic',
      signals: ['same-counterparty'],
      share: 1,
      unique: true,
      purchase: side(purchase),
      inflow: side(inflow),
      appliedHere: false,
      appliedAt: null,
      ...patch,
    };
  }
  async function bankRow(
    id: string,
    amount: number,
    {
      date = '2026-11-10',
      payee = 'store',
      category = null as string | null,
      account = 'acct-open',
    } = {},
  ) {
    return db.insertTransaction({
      account,
      date,
      amount,
      payee,
      category,
      imported_id: `big-money:${id}`,
      imported_payee: 'FIXTURE STORE 123',
    });
  }
  function server(routes: Record<string, (body: unknown) => unknown>) {
    const config = getServer();
    if (!config) throw new Error('no server configured in tests');
    const calls: Array<{ path: string; body: unknown }> = [];
    vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
      const path = String(url).replace(config.FINANCIAL_SERVER, '');
      calls.push({ path, body });
      const route = routes[path];
      if (!route) throw new PostError('not-found');
      return route(body);
    });
    return calls;
  }
  const emptyPlan = () => ({
    upserts: [],
    deletions: [],
    excluded: [],
    transfers: [],
    unlinks: [],
  });

  beforeEach(async () => {
    await db.insertPayee({ id: 'store', name: 'Fixture Store' });
    await db.insertPayee({ id: 'friend', name: 'Fixture Friend' });
    await db.insertCategoryGroup({ id: 'group', name: 'Group' });
    for (const id of ['clothing', 'dining']) {
      await db.insertCategory({ id, name: id, cat_group: 'group' });
    }
  });

  it('says for each match what the budget holds: a proposal, applied, or held and why', async () => {
    await bankRow('p-buy', -8000, { date: '2026-11-01', category: 'clothing' });
    await bankRow('p-back', 8000);
    // Applied here: the inflow holds what the record says was applied.
    await bankRow('a-buy', -2000, { date: '2026-11-01', category: 'dining' });
    await bankRow('a-back', 2000, { category: 'dining' });
    await db.update('preferences', {
      id: 'refund-link-applied',
      value: JSON.stringify({
        revision: 1,
        before: null,
        applied: { category: 'dining' },
      }),
    });
    // Automatic, but the inflow already has a category.
    await bankRow('c-buy', -3000, { date: '2026-11-01', category: 'clothing' });
    await bankRow('c-back', 3000, { category: 'dining' });
    // Applied on another device; this copy has no record yet.
    await bankRow('w-buy', -4000, { date: '2026-11-01', category: 'clothing' });
    await bankRow('w-back', 4000);
    // The purchase has no category to follow.
    await bankRow('u-buy', -5000, { date: '2026-11-01' });
    await bankRow('u-back', 5000);
    // The user changed it after it was applied.
    await bankRow('y-buy', -6000, { date: '2026-11-01', category: 'clothing' });
    await bankRow('y-back', 6000, { category: 'dining' });
    await db.update('preferences', {
      id: 'refund-link-yours',
      value: JSON.stringify({
        revision: 1,
        before: null,
        applied: { category: 'clothing' },
      }),
    });
    // Nothing holds it: the next sync applies it, so it is not listed.
    await bankRow('n-buy', -7000, { date: '2026-11-01', category: 'clothing' });
    await bankRow('n-back', 7000);
    // Its inflow is not in the budget yet.
    await bankRow('m-buy', -9000, { date: '2026-11-01', category: 'clothing' });
    const linked = { status: 'linked' as const };
    server({
      '/refunds': () => [
        entry('proposed', 'p-buy', 'p-back', {
          kind: 'reimbursement',
          share: 2,
        }),
        entry('applied', 'a-buy', 'a-back', linked),
        entry('categorized', 'c-buy', 'c-back', linked),
        entry('waiting', 'w-buy', 'w-back', {
          ...linked,
          appliedHere: true,
          appliedAt: '2026-11-11T00:00:00.000Z',
        }),
        entry('uncategorized', 'u-buy', 'u-back', linked),
        entry('yours', 'y-buy', 'y-back', linked),
        entry('next-sync', 'n-buy', 'n-back', linked),
        entry('missing', 'm-buy', 'm-back'),
      ],
    });

    const result = await review();

    if (!('data' in result)) throw new Error(result.error);
    expect(
      result.data.map(item => [
        item.entry.matchId,
        item.state,
        item.inflow.amount,
      ]),
    ).toEqual([
      ['proposed', { kind: 'proposed' }, 8000],
      ['applied', { kind: 'applied' }, 2000],
      ['categorized', { kind: 'held', reason: 'categorized' }, 3000],
      ['waiting', { kind: 'held', reason: 'applied-on-its-way' }, 4000],
      [
        'uncategorized',
        { kind: 'held', reason: 'purchase-uncategorized' },
        5000,
      ],
      ['yours', { kind: 'held', reason: 'categorized-by-you' }, 6000],
    ]);
    expect(result.data[0].purchase).toMatchObject({
      date: '2026-11-01',
      amount: -8000,
      payee: 'Fixture Store',
      category: 'clothing',
    });
  });

  it('records a decision, then brings the budget to the new plan without refreshing banks', async () => {
    const calls = server({
      '/refunds/decide': () => ({ id: 'match', status: 'linked', revision: 2 }),
      '/plan': emptyPlan,
      '/acknowledge': () => null,
    });

    const result = await decide({
      matchId: 'match',
      revision: 1,
      decision: { kind: 'link' },
    });

    expect(result).toEqual({
      data: { revision: 2, applied: true, held: null },
    });
    // The budget follows the new plan; no bank is refreshed.
    expect(calls.map(c => c.path)).toEqual(['/refunds/decide', '/plan']);
    expect(calls[0].body).toEqual({
      matchId: 'match',
      revision: 1,
      decision: { kind: 'link' },
    });
  });

  it("returns the server's refusal of a decision, and does not sync", async () => {
    const calls = server({
      '/refunds/decide': () => {
        throw new PostError('financial-refund-changed');
      },
    });

    expect(
      await decide({
        matchId: 'match',
        revision: 1,
        decision: { kind: 'reject' },
      }),
    ).toEqual({ error: 'financial-refund-changed' });
    expect(calls.map(c => c.path)).toEqual(['/refunds/decide']);
  });

  it('lists the purchases an inflow could pay back: bank outflows in the window, full and even shares first', async () => {
    const inflow = await bankRow('back', 2500, {
      date: '2026-11-20',
      payee: 'friend',
    });
    await bankRow('half', -5000, { date: '2026-11-15' });
    await bankRow('full', -2500, { date: '2026-11-01' });
    await bankRow('partial', -9000, { date: '2026-11-18' });
    await bankRow('older-full', -2500, { date: '2026-09-01' });
    // Out of the running: smaller than the inflow, after it, past 90
    // days, not a bank row, an opening balance, in a transfer.
    await bankRow('smaller', -2000, { date: '2026-11-19' });
    await bankRow('later', -2500, { date: '2026-11-21' });
    await bankRow('too-old', -2500, { date: '2026-08-01' });
    await db.insertTransaction({
      account: 'acct-open',
      date: '2026-11-19',
      amount: -2500,
    });
    await db.insertTransaction({
      account: 'acct-open',
      date: '2026-11-19',
      amount: -2500,
      imported_id: 'big-money:opening:acct',
    });
    await db.insertAccount({ id: 'acct-savings', name: 'Savings' });
    const moved = await bankRow('moved', -2500, { date: '2026-11-19' });
    const other = await bankRow('moved-in', 2500, {
      date: '2026-11-19',
      account: 'acct-savings',
    });
    await db.updateTransaction({ id: moved, transfer_id: other });
    // Pending at the bank, and in an off-budget account.
    const pending = await bankRow('pending', -2500, { date: '2026-11-19' });
    await db.updateTransaction({ id: pending, pending: true });
    await db.insertAccount({ id: 'acct-off', name: 'Off', offbudget: 1 });
    await bankRow('off-budget', -2500, {
      date: '2026-11-19',
      account: 'acct-off',
    });
    // Two equal purchases on one day list in a stable order.
    await bankRow('tie-b', -2500, { date: '2026-11-05' });
    await bankRow('tie-a', -2500, { date: '2026-11-05' });

    const result = await candidates({ inflowId: inflow });

    if (!('data' in result)) throw new Error(result.error);
    expect(
      result.data.map(c => [c.canonicalId, c.share, c.purchase.date]),
    ).toEqual([
      ['tie-a', 1, '2026-11-05'],
      ['tie-b', 1, '2026-11-05'],
      ['full', 1, '2026-11-01'],
      ['older-full', 1, '2026-09-01'],
      ['half', 2, '2026-11-15'],
      ['partial', 0, '2026-11-18'],
    ]);
    expect(result.data[0].purchase.payee).toBe('Fixture Store');
  });

  it('offers nothing for a row that did not come from the bank', async () => {
    const own = await db.insertTransaction({
      account: 'acct-open',
      date: '2026-11-20',
      amount: 2500,
    });
    await bankRow('full', -2500, { date: '2026-11-01' });

    expect(await candidates({ inflowId: own })).toEqual({
      error: 'financial-refund-not-bank-row',
    });
  });

  it('says when the budget holds a pick: the purchase has no category to give', async () => {
    const inflow = await bankRow('back', 2500, { date: '2026-11-20' });
    const purchase = await bankRow('full', -2500, { date: '2026-11-01' });
    const row = (id: string, actual: string, amount: number, date: string) => ({
      canonicalId: id,
      actualTransactionId: actual,
      transaction: {
        account: 'acct-open',
        date,
        amount,
        imported_id: `big-money:${id}`,
        imported_payee: 'FIXTURE STORE 123',
        pending: false,
      },
    });
    server({
      '/refunds/pick': () => ({ id: 'match-9', status: 'linked', revision: 1 }),
      '/plan': () => ({
        ...emptyPlan(),
        upserts: [
          row('back', inflow, 2500, '2026-11-20'),
          row('full', purchase, -2500, '2026-11-01'),
        ],
        refunds: [
          {
            matchId: 'match-9',
            revision: 1,
            decidedBy: 'user',
            purchase: { ...side('full'), actualTransactionId: purchase },
            inflow: { ...side('back'), actualTransactionId: inflow },
            appliedHere: false,
            appliedAt: null,
          },
        ],
      }),
      '/acknowledge': () => null,
    });

    const result = await pick({ purchaseId: purchase, inflowId: inflow });

    expect(result).toEqual({
      data: {
        matchId: 'match-9',
        revision: 1,
        applied: true,
        held: 'purchase-uncategorized',
        undo: [],
      },
    });
  });

  it('records a pick by the rows the server knows, then syncs', async () => {
    const inflow = await bankRow('back', 2500, { date: '2026-11-20' });
    const purchase = await bankRow('full', -2500, { date: '2026-11-01' });
    const steps = [
      { matchId: 'match-9', revision: 1, decision: { kind: 'reject' } },
      {
        matchId: 'match-3',
        revision: 2,
        decision: {
          kind: 'restore',
          status: 'proposed',
          decidedBy: 'automatic',
        },
      },
    ];
    const calls = server({
      '/refunds/pick': () => ({
        id: 'match-9',
        status: 'linked',
        revision: 1,
        undo: steps,
      }),
      '/plan': emptyPlan,
      '/acknowledge': () => null,
    });

    const result = await pick({ purchaseId: purchase, inflowId: inflow });

    expect(result).toEqual({
      data: {
        matchId: 'match-9',
        revision: 1,
        applied: true,
        held: null,
        undo: steps,
      },
    });
    expect(calls[0]).toEqual({
      path: '/refunds/pick',
      body: { purchaseId: 'full', inflowId: 'back' },
    });
  });

  it('takes a decision back in order, then syncs once', async () => {
    const steps = [
      { matchId: 'match-9', revision: 1, decision: { kind: 'reject' } },
      {
        matchId: 'match-3',
        revision: 2,
        decision: {
          kind: 'restore',
          status: 'proposed',
          decidedBy: 'automatic',
        },
      },
    ] as const;
    const calls = server({
      '/refunds/decide': () => ({ revision: 3 }),
      '/plan': emptyPlan,
      '/acknowledge': () => null,
    });

    const result = await undo({ steps: [...steps] });

    expect(result).toEqual({
      data: { applied: true, held: null, incomplete: null },
    });
    expect(calls.map(c => [c.path, c.body])).toEqual([
      ['/refunds/decide', steps[0]],
      ['/refunds/decide', steps[1]],
      ['/plan', expect.anything()],
    ]);
  });

  it('stops an Undo at the first step the server refuses', async () => {
    const steps = [
      { matchId: 'match-9', revision: 1, decision: { kind: 'reject' } },
      { matchId: 'match-3', revision: 2, decision: { kind: 'reject' } },
    ] as const;
    // The first step refused: nothing changed, nothing to sync.
    let calls = server({
      '/refunds/decide': () => {
        throw new PostError('financial-refund-changed');
      },
    });
    expect(await undo({ steps: [...steps] })).toEqual({
      error: 'financial-refund-changed',
    });
    expect(calls.map(c => c.path)).toEqual(['/refunds/decide']);

    // A later step refused: what was undone is applied, and said.
    vi.restoreAllMocks();
    let n = 0;
    calls = server({
      '/refunds/decide': () => {
        if (n++ === 0) return { revision: 2 };
        throw new PostError('financial-refund-conflict');
      },
      '/plan': emptyPlan,
      '/acknowledge': () => null,
    });
    expect(await undo({ steps: [...steps] })).toEqual({
      data: {
        applied: true,
        held: null,
        incomplete: 'financial-refund-conflict',
      },
    });
    expect(calls.map(c => c.path)).toEqual([
      '/refunds/decide',
      '/refunds/decide',
      '/plan',
    ]);
  });
});

describe('the held list', () => {
  function planHolding(reconciled: string): LedgerPlan {
    const transaction = (id: string, account: string, amount: number) => ({
      account,
      date: '2026-11-03',
      amount,
      imported_id: `big-money:${id}`,
      imported_payee: `Bank ${id}`,
      pending: false,
    });
    return {
      upserts: [
        {
          canonicalId: 'l',
          actualTransactionId: reconciled,
          transaction: transaction('l', 'acct-open', -1000),
        },
        {
          canonicalId: 'na',
          actualTransactionId: null,
          transaction: transaction('na', 'acct-closed', -50),
        },
      ],
      deletions: [],
      excluded: [],
    };
  }

  it("lists what the sync would hold, from the server's latest plan, and writes nothing", async () => {
    const reconciled = await db.insertTransaction({
      account: 'acct-open',
      date: '2026-11-03',
      amount: -900,
      imported_id: 'big-money:l',
      reconciled: true,
    });
    const request = vi
      .spyOn(requests, 'post')
      .mockResolvedValue(planHolding(reconciled));
    const before = new Date().toISOString();
    const result = await reviewHeld({});
    const after = new Date().toISOString();
    if (!('data' in result)) throw new Error(result.error);
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/\/plan$/),
      { budgetCurrency: 'USD' },
      expect.objectContaining({ 'X-Actual-File-Id': 'financial-budget' }),
    );
    // It says when the list was worked out.
    expect(result.data.asOf >= before && result.data.asOf <= after).toBe(true);
    expect(
      result.data.rows.map(({ key, reason, account }) => ({
        key,
        reason,
        account,
      })),
    ).toEqual([
      { key: 'l', reason: 'locked', account: 'acct-open' },
      { key: 'na', reason: 'account-unavailable', account: 'acct-closed' },
    ]);
    expect(await db.all('SELECT amount FROM v_transactions_internal')).toEqual([
      { amount: -900 },
    ]);

    const one = await reviewHeld({ accountId: 'acct-closed' });
    expect('data' in one && one.data.rows.map(r => r.key)).toEqual(['na']);
  });

  it('says the plan could not be read rather than listing nothing', async () => {
    vi.spyOn(requests, 'post').mockRejectedValue(
      new PostError('network-failure'),
    );
    expect(await reviewHeld({})).toEqual({ error: 'network-failure' });
    vi.mocked(asyncStorage.getItem).mockResolvedValue(undefined);
    expect(await reviewHeld({})).toEqual({ error: 'unauthorized' });
  });
});
