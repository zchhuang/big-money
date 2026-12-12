import * as db from '#server/db';
import type { LedgerPlanBalance } from '#types/models';

import type { BankBalanceCheck } from './models';
import { checkBalances } from './openings';

// SQLite limits bound parameters per statement.
const CHUNK = 400;

const PREF_PREFIX = 'bank-balance-';

/**
 * The bank balance a budget account was last compared with, kept between
 * syncs as a synced preference so every device shows the same check. The
 * amount also goes to the account's `balance_current`, which Actual's
 * reconcile offers as the last balance from the bank.
 */
type StoredBankBalance = Omit<LedgerPlanBalance, 'account'>;

/** What each account holds, pending rows apart. A split line counts as
 * pending when its parent is. */
export async function readTotals(accounts: string[]) {
  const totals = new Map<string, { posted: number; pending: number }>();
  for (let i = 0; i < accounts.length; i += CHUNK) {
    const chunk = accounts.slice(i, i + CHUNK);
    const rows = await db.all<{
      account: string;
      amount: number;
      pending: 0 | 1 | null;
    }>(
      `SELECT t.account, t.amount, COALESCE(p.pending, t.pending) AS pending
         FROM v_transactions_internal t
         LEFT JOIN v_transactions_internal p ON p.id = t.parent_id
        WHERE t.tombstone = 0 AND t.is_parent = 0
          AND t.account IN (${chunk.map(() => '?').join(',')})`,
      chunk,
    );
    for (const row of rows) {
      const total = totals.get(row.account) ?? { posted: 0, pending: 0 };
      if (row.pending === 1) total.pending += row.amount;
      else total.posted += row.amount;
      totals.set(row.account, total);
    }
  }
  return totals;
}

/**
 * Keeps the plan's bank balances for the check on screen. Runs inside the
 * sync's mutation. An account the plan no longer compares (unmapped) loses
 * its stored balance; a plan with no balances at all (a server older than
 * W2.2) changes nothing.
 */
export async function saveBankBalances(
  balances: readonly LedgerPlanBalance[] | undefined,
) {
  if (!balances) return;
  const accounts = new Set(
    (
      await db.all<{ id: string }>(
        'SELECT id FROM accounts WHERE tombstone = 0',
      )
    ).map(a => a.id),
  );
  const kept = new Set<string>();
  for (const { account, ...stored } of balances) {
    if (!accounts.has(account)) continue;
    kept.add(account);
    await db.update('preferences', {
      id: PREF_PREFIX + account,
      value: JSON.stringify(stored satisfies StoredBankBalance),
    });
    await db.update('accounts', {
      id: account,
      balance_current: stored.bankBalance,
    });
  }
  const stale = await db.all<{ id: string }>(
    `SELECT id FROM preferences WHERE id LIKE '${PREF_PREFIX}%' AND value IS NOT NULL`,
  );
  for (const { id } of stale) {
    const account = id.slice(PREF_PREFIX.length);
    if (kept.has(account)) continue;
    // CRDT rows cannot be deleted; a null value reads as no balance.
    await db.update('preferences', { id, value: null });
    if (accounts.has(account)) {
      await db.update('accounts', { id: account, balance_current: null });
    }
  }
}

function parseStored(value: string): StoredBankBalance | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'bankBalance' in parsed &&
      'asOf' in parsed &&
      'unavailable' in parsed &&
      Array.isArray(parsed.unavailable)
    ) {
      return parsed as StoredBankBalance;
    }
  } catch {
    // An unreadable value is treated as no balance.
  }
  return null;
}

// A Starting Balance row Big Money wrote that is still live and not
// reconciled: the next sync moves it to keep the account at the bank's
// balance.
async function hasFollowingOpening(account: string) {
  const row = await db.first<{ id: string }>(
    `SELECT id FROM v_transactions_internal
      WHERE account = ? AND tombstone = 0 AND reconciled = 0
        AND imported_id LIKE 'big-money:opening:%'
      LIMIT 1`,
    [account],
  );
  return row != null;
}

/**
 * The account set against the bank balance from the last sync, with the
 * budget as it is now. Null when no sync compared it with a bank.
 */
export async function readBankBalanceCheck(
  account: string,
): Promise<BankBalanceCheck | null> {
  const pref = await db.first<{ value: string | null }>(
    'SELECT value FROM preferences WHERE id = ?',
    [PREF_PREFIX + account],
  );
  const stored = pref?.value ? parseStored(pref.value) : null;
  if (!stored) return null;
  const [check] = checkBalances(
    [{ account, ...stored }],
    await readTotals([account]),
  );
  return { ...check, openingFollows: await hasFollowingOpening(account) };
}
