import { useEffect, useRef, useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  FinancialAccountEntity,
  FinancialAccountListEntity,
} from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import { accountQueries } from '#accounts';

// Where a bank account's rows go in this budget.
export type MappingChoice =
  | { kind: 'none' }
  | { kind: 'account'; accountId: string }
  | { kind: 'new' };

// A request that throws (the app's server failed, say) answers like one that
// was refused, so a move still restores what it unmapped.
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
   * Sends a bank account's rows to a budget account, a new one, or nowhere,
   * from `importStartDate` (null: all history). Moving to another budget
   * account unmaps it first: rows already imported stay where they are.
   */
  async function choose(
    account: FinancialAccountEntity,
    choice: MappingChoice,
    importStartDate: string | null,
  ) {
    // A second choice while one is saving would start from a mapping that
    // is about to change.
    if (inFlight.current.has(account.id)) return;
    inFlight.current.add(account.id);
    setSaving(previous => [...previous, account.id]);
    setErrors(previous =>
      Object.fromEntries(
        Object.entries(previous).filter(([id]) => id !== account.id),
      ),
    );
    try {
      const error = await apply(account, choice, importStartDate);
      if (error) {
        setErrors(previous => ({ ...previous, [account.id]: error }));
      }
    } finally {
      inFlight.current.delete(account.id);
      setSaving(previous => previous.filter(id => id !== account.id));
    }
    await load();
  }

  // The change itself; returns the reason it failed, if it did.
  async function apply(
    account: FinancialAccountEntity,
    choice: MappingChoice,
    importStartDate: string | null,
  ): Promise<string | null> {
    const current = account.actualAccountId;
    const keeps = choice.kind === 'account' && choice.accountId === current;
    if (current && !keeps) {
      const result = await settled(
        send('financial-account-unmap', { id: account.id }),
      );
      if ('error' in result) return result.error;
    }
    if (choice.kind === 'none') return null;
    const result = await settled(
      choice.kind === 'account'
        ? send('financial-account-map', {
            id: account.id,
            actualAccountId: choice.accountId,
            importStartDate,
          })
        : send('financial-account-map-new', {
            id: account.id,
            name: account.name,
            importStartDate,
          }),
    );
    if (!('error' in result)) {
      if (choice.kind === 'new') {
        await queryClient.invalidateQueries({
          queryKey: accountQueries.lists(),
        });
      }
      return null;
    }
    if (!current || keeps) return result.error;
    // Unmapped but not mapped anew: put the previous mapping back, so a
    // failed move does not silently stop the account importing.
    const restored = await settled(
      send('financial-account-map', {
        id: account.id,
        actualAccountId: current,
        importStartDate: account.importStartDate,
      }),
    );
    return 'error' in restored ? 'financial-mapping-lost' : result.error;
  }

  return { accounts, available, errors, saving, forConnection, choose, load };
}
