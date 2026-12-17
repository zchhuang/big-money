import { useEffect, useRef, useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  Adoption,
  HistoryPreview,
} from '@actual-app/core/server/financial-sync/history-preview';
import type {
  FinancialAccountEntity,
  FinancialAccountListEntity,
} from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import { accountQueries } from '#accounts';
import { WEALTH_KEY } from '#components/wealth/wealthKey';
import { financialQueries } from '#financial/queries';

// Where a bank account's rows go in this budget.
export type MappingChoice =
  | { kind: 'none' }
  | { kind: 'account'; accountId: string }
  | { kind: 'new' };

/** What the person confirmed in the preview of a mapping. */
export type ConfirmedPreview = {
  previewRevision: string;
  adopt: Adoption[];
};

type SaveResult = { data: FinancialAccountEntity | null } | { error: string };

// A request that throws (the app's server failed, say) answers like one that
// was refused.
async function settled<T extends object>(
  request: Promise<T>,
): Promise<T | { error: string }> {
  try {
    return await request;
  } catch {
    return { error: 'request-failed' };
  }
}

// The financial module (and so the mapping screen) is missing or not
// reachable: nothing to show rather than an error.
const UNAVAILABLE = new Set([
  'financial-not-configured',
  'financial-invalid-configuration',
  'no-server',
  'unauthorized',
  'budget-not-synced',
]);

/**
 * The bank accounts collected for this budget's financial profile, with
 * where each one's rows go in this budget. Several bank accounts may fill
 * the same budget account.
 */
export function useFinancialAccounts(reloadKey: unknown = null) {
  const queryClient = useQueryClient();
  const [accounts, setAccounts] = useState<FinancialAccountListEntity[]>([]);
  const [available, setAvailable] = useState(false);
  // A failed change, by bank account; a later reload keeps it.
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Bank accounts with a change in flight; each row saves on its own.
  const [saving, setSaving] = useState<string[]>([]);
  // Accounts the owner said are not the mapped account they look like
  // ("This is a different account"), each with the account it was shown:
  // their preview and mapping name it, the server refuses if it is no
  // longer the one it finds, and records it.
  const [distinct, setDistinct] = useState<Record<string, string>>({});
  function markDistinct(account: FinancialAccountListEntity) {
    const twin = account.looksLike;
    if (!twin) return;
    setDistinct(previous => ({ ...previous, [account.id]: twin }));
  }
  function distinctFlag(account: FinancialAccountEntity) {
    const twin = distinct[account.id];
    return twin === undefined ? {} : { confirmDistinct: twin };
  }
  const inFlight = useRef(new Set<string>());
  const loadRun = useRef(0);

  async function load() {
    const run = ++loadRun.current;
    const result = await send('financial-accounts-get');
    if (run !== loadRun.current) return;
    if ('error' in result) {
      setAvailable(!UNAVAILABLE.has(result.error));
      return;
    }
    setAvailable(true);
    setAccounts(result.data);
  }

  useEffect(() => {
    void load();
  }, [reloadKey]);

  /** The bank accounts that came from one connection. */
  function forConnection(provider: string, connectionId: string) {
    return accounts.filter(account =>
      account.connections.some(
        source =>
          source.provider === provider && source.connectionId === connectionId,
      ),
    );
  }

  /**
   * What a mapping would bring into the budget, before anything is saved
   * (W2.3): its rows by month, its opening, and the rows already there.
   */
  async function preview(
    account: FinancialAccountEntity,
    choice: Exclude<MappingChoice, { kind: 'none' }>,
    importStartDate: string | null,
  ): Promise<{ data: HistoryPreview } | { error: string }> {
    return settled(
      send('financial-account-preview', {
        id: account.id,
        actualAccountId: choice.kind === 'account' ? choice.accountId : null,
        importStartDate,
        ...distinctFlag(account),
      }),
    );
  }

  /**
   * Sends a bank account's rows to a budget account, a new one, or nowhere,
   * from `importStartDate` (null: all history), and returns why it failed,
   * if it did. A confirmed preview sends its revision and the rows to keep.
   * Rows already imported stay where they are.
   */
  async function choose(
    account: FinancialAccountEntity,
    choice: MappingChoice,
    importStartDate: string | null,
    confirmed?: ConfirmedPreview,
  ): Promise<string | null> {
    // A second choice while one is saving would start from a mapping that
    // is about to change.
    if (inFlight.current.has(account.id)) return null;
    const result = await save(account, choice, importStartDate, confirmed);
    return 'error' in result ? result.error : null;
  }

  /**
   * Sends an account not in the budget to a new budget account, without the
   * preview: a new account holds nothing its rows could overlap (L055).
   * Returns the budget account it made, or why it made none.
   */
  async function addNew(
    account: FinancialAccountEntity,
    importStartDate: string,
  ): Promise<{ actualAccountId: string } | { error: string }> {
    if (inFlight.current.has(account.id)) return { error: 'request-failed' };
    const result = await save(account, { kind: 'new' }, importStartDate);
    if ('error' in result) return result;
    const actualAccountId = result.data?.actualAccountId;
    return actualAccountId ? { actualAccountId } : { error: 'request-failed' };
  }

  async function save(
    account: FinancialAccountEntity,
    choice: MappingChoice,
    importStartDate: string | null,
    confirmed?: ConfirmedPreview,
  ): Promise<SaveResult> {
    inFlight.current.add(account.id);
    setSaving(previous => [...previous, account.id]);
    setErrors(previous =>
      Object.fromEntries(
        Object.entries(previous).filter(([id]) => id !== account.id),
      ),
    );
    let result: SaveResult;
    try {
      result = await apply(account, choice, importStartDate, confirmed);
      if ('error' in result) {
        const failed = result.error;
        setErrors(previous => ({ ...previous, [account.id]: failed }));
      }
    } finally {
      inFlight.current.delete(account.id);
      setSaving(previous => previous.filter(id => id !== account.id));
    }
    // Bank sync and the automatic updates read which accounts are mapped
    // from here, and would keep an answer from before the change.
    void queryClient.invalidateQueries({
      queryKey: financialQueries.accounts().queryKey,
    });
    void queryClient.invalidateQueries({ queryKey: WEALTH_KEY });
    await load();
    return result;
  }

  // The change itself: the account after it, or why it failed. A move is
  // one request (`moveFrom`), which the server makes atomically, so a
  // refused move leaves the account importing where it was.
  async function apply(
    account: FinancialAccountEntity,
    choice: MappingChoice,
    importStartDate: string | null,
    confirmed?: ConfirmedPreview,
  ): Promise<SaveResult> {
    const current = account.actualAccountId;
    if (choice.kind === 'none') {
      if (!current) return { data: null };
      return settled(send('financial-account-unmap', { id: account.id }));
    }
    const keeps = choice.kind === 'account' && choice.accountId === current;
    const move = current && !keeps ? { moveFrom: current } : {};
    const revision = confirmed
      ? { previewRevision: confirmed.previewRevision }
      : {};
    // A new budget account holds nothing to keep.
    const adopt = confirmed?.adopt.length ? { adopt: confirmed.adopt } : {};
    const result = await settled(
      choice.kind === 'account'
        ? send('financial-account-map', {
            id: account.id,
            actualAccountId: choice.accountId,
            importStartDate,
            ...move,
            ...revision,
            ...adopt,
            ...distinctFlag(account),
          })
        : send('financial-account-map-new', {
            id: account.id,
            name: account.name,
            importStartDate,
            ...move,
            ...revision,
            ...distinctFlag(account),
          }),
    );
    if ('error' in result) return result;
    if (choice.kind === 'new') {
      await queryClient.invalidateQueries({
        queryKey: accountQueries.lists(),
      });
    }
    return result;
  }

  return {
    accounts,
    available,
    errors,
    saving,
    distinct,
    markDistinct,
    forConnection,
    preview,
    choose,
    addNew,
    load,
  };
}
