import { useEffect, useRef, useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type { FinancialAccountEntity } from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import { accountQueries } from '#accounts';

// Where a bank account's rows go in this budget.
export type MappingChoice =
  | { kind: 'none' }
  | { kind: 'account'; accountId: string }
  | { kind: 'new' };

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
  const [accounts, setAccounts] = useState<FinancialAccountEntity[]>([]);
  const [available, setAvailable] = useState(false);
  // A failed change, by bank account; a later reload keeps it.
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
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
    setSaving(account.id);
    setErrors(previous =>
      Object.fromEntries(
        Object.entries(previous).filter(([id]) => id !== account.id),
      ),
    );
    const current = account.actualAccountId;
    const keeps = choice.kind === 'account' && choice.accountId === current;
    let error: string | null = null;
    if (current && !keeps) {
      const result = await send('financial-account-unmap', { id: account.id });
      if ('error' in result) error = result.error;
    }
    if (!error && choice.kind === 'account') {
      const result = await send('financial-account-map', {
        id: account.id,
        actualAccountId: choice.accountId,
        importStartDate,
      });
      if ('error' in result) error = result.error;
    } else if (!error && choice.kind === 'new') {
      const result = await send('financial-account-map-new', {
        id: account.id,
        name: account.name,
        importStartDate,
      });
      if ('error' in result) {
        error = result.error;
      } else {
        await queryClient.invalidateQueries({
          queryKey: accountQueries.lists(),
        });
      }
    }
    if (error) {
      const reason = error;
      setErrors(previous => ({ ...previous, [account.id]: reason }));
    }
    setSaving(null);
    await load();
  }

  return { accounts, available, errors, saving, forConnection, choose, load };
}
