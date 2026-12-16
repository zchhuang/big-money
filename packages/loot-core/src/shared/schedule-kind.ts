import type { ScheduleEntity, StoredScheduleKind } from '#types/models';

import { getScheduledAmount } from './schedules';

export type ScheduleKind = StoredScheduleKind | 'income';

export type ResolvedScheduleKind = {
  kind: ScheduleKind;
  /** `data`: the amount or payee says so. `guess`: nobody confirmed it. */
  source: 'data' | 'owner' | 'guess';
};

export type ScheduleAccounts = {
  /** Each transfer payee's account. */
  transferAccounts: ReadonlyMap<string, string>;
  /** Accounts that look like loans: what goes to them probably pays one off. */
  loanAccounts: ReadonlySet<string>;
};

type KindSchedule = Pick<ScheduleEntity, 'kind'> & {
  _payee: string | null;
  _amount: ScheduleEntity['_amount'] | null;
};

const TRANSFER_KINDS = ['loan', 'transfer'] as const;
const PAYMENT_KINDS = ['bill', 'subscription', 'loan'] as const;

/** The kinds the owner can choose between; none for income. */
export function getKindChoices(
  schedule: KindSchedule,
  { transferAccounts }: ScheduleAccounts,
): readonly StoredScheduleKind[] {
  if (isIncoming(schedule)) {
    return [];
  }
  return schedule._payee != null && transferAccounts.has(schedule._payee)
    ? TRANSFER_KINDS
    : PAYMENT_KINDS;
}

/**
 * What a schedule is, and who says so; null when nothing does. A stored kind
 * that no longer fits (the payee became an account) is passed over, not
 * erased.
 */
export function getScheduleKind(
  schedule: KindSchedule,
  accounts: ScheduleAccounts,
): ResolvedScheduleKind | null {
  const target =
    schedule._payee == null
      ? undefined
      : accounts.transferAccounts.get(schedule._payee);

  if (isIncoming(schedule)) {
    return { kind: target == null ? 'income' : 'transfer', source: 'data' };
  }
  const chosen = getKindChoices(schedule, accounts).find(
    kind => kind === schedule.kind,
  );
  if (chosen) {
    return { kind: chosen, source: 'owner' };
  }
  if (target == null) {
    return null;
  }
  return accounts.loanAccounts.has(target)
    ? { kind: 'loan', source: 'guess' }
    : { kind: 'transfer', source: 'data' };
}

function isIncoming({ _amount }: KindSchedule) {
  return _amount != null && getScheduledAmount(_amount) > 0;
}
