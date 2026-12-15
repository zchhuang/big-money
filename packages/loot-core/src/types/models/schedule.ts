import type { AccountEntity } from './account';
import type { PayeeEntity } from './payee';
import type { RuleActionEntity, RuleConditionEntity, RuleEntity } from './rule';

export type RecurPattern = {
  value: number;
  type: 'SU' | 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'day';
};

export type RecurConfig = {
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval?: number;
  patterns?: RecurPattern[];
  skipWeekend?: boolean;
  start: string;
  endMode?: 'never' | 'after_n_occurrences' | 'on_date';
  endOccurrences?: number;
  endDate?: string;
  weekendSolveMode?: 'before' | 'after';
};

/** The kinds the owner can set. Income is always read from the amount. */
export type StoredScheduleKind = 'bill' | 'subscription' | 'loan' | 'transfer';

export type ScheduleEntity = {
  id: string;
  name?: string;
  rule: RuleEntity['id'];
  next_date: string;
  completed: boolean;
  posts_transaction: boolean;
  custom_upcoming_length?: string | null;
  /** What the owner says it is; `getScheduleKind` adds what the data says. */
  kind?: StoredScheduleKind | null;
  tombstone: boolean;
  sort_order?: number;

  // These are special fields that are actually pulled from the
  // underlying rule
  _payee: PayeeEntity['id'];
  _account: AccountEntity['id'];
  _amount: number | { num1: number; num2: number };
  _amountOp: string;
  _date: RecurConfig | string;
  _conditions: RuleConditionEntity[];
  _actions: RuleActionEntity[];
  _has_splits?: boolean;
};

export type DiscoverScheduleEntity = {
  id: ScheduleEntity['id'];
  account: AccountEntity['id'];
  payee: PayeeEntity['id'];
  date: RecurConfig;
  amount: ScheduleEntity['_amount'];
  _conditions: ScheduleEntity['_conditions'];
  /** Dismissal keys under the payees since merged into `payee`. */
  mergedKeys?: string[];
  evidence?: {
    transactionCount: number;
    firstDate: string;
    lastDate: string;
    minAmount: number;
    maxAmount: number;
  };
};
