// Alert settings (W10 M4.2, plans/alerts.md decisions 6 and 7): validation
// and the on/off transitions. What is raised belongs to the profile; how it
// reaches someone belongs to that person.
import type { Money } from '#financial/models';

import { DEFAULT_QUIET_HOURS, isQuietTime } from './delivery/quiet-hours';
import type {
  AlertSettings,
  AlertSettingsChange,
  BudgetLimitSettings,
  PersonAlertSettings,
  ProfileAlertSettings,
  SwitchableType,
} from './models';
import { SWITCHABLE_TYPES } from './models';
import type { AlertSettingsRepository } from './settings-repository';
import { DEFAULT_THRESHOLD } from './sources/transaction-large';

/** The account facts settings are checked against: this profile's own. */
export type SettingsAccount = {
  id: string;
  type: string;
  currency: { code: string; scale: number };
};

export const DEFAULT_SUMMARY_TIME = '08:00';
/** More watched accounts than anyone needs, and a bound on the payload. */
export const MAX_WATCHED_ACCOUNTS = 50;

/** More categories than a budget has, and a bound on the payload. */
const MAX_CATEGORY_LEVELS = 500;

const DEFAULTS: ProfileAlertSettings = {
  'budget.limit': {
    enabled: true,
    close: 80,
    over: 100,
    month: true,
    categories: [],
  },
  'bill.attention': { enabled: true },
  'held.attention': { enabled: true },
  'transaction.large': { enabled: true, threshold: DEFAULT_THRESHOLD },
  'balance.low': { enabled: false, accounts: [] },
};

/** The types that are on or off, with nothing else to choose. */
const SWITCH_ONLY = ['bill.attention', 'held.attention'] as const;

/** Low balances are watched on bank accounts only (plans/alerts.md M4). */
// Accounts that hold money: a bank's, and a wallet's (a Venmo balance).
const LOW_BALANCE_ACCOUNTS = new Set(['bank', 'wallet']);
const SUMMARY_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MINOR = /^\d{1,30}$/;
const ID = /^[\x21-\x7e]{1,200}$/;

/** Every reason a change is refused; the app words each. */
export const SETTINGS_REFUSALS = [
  'invalid-alert-settings',
  'invalid-alert-type',
  'invalid-alert-threshold',
  'invalid-alert-account',
  'invalid-alert-budget',
  'invalid-alert-timezone',
  'invalid-alert-summary-time',
  'invalid-alert-quiet-hours',
  'invalid-alert-lock-screen',
] as const;

/** Whether `error` is a refused change, rather than a failure. */
export function isSettingsRefusal(error: unknown): error is Error {
  return (
    error instanceof Error &&
    SETTINGS_REFUSALS.some(reason => reason === error.message)
  );
}

function fail(reason: (typeof SETTINGS_REFUSALS)[number]): never {
  throw new Error(reason);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A positive amount in a currency this profile has an account in, at that
 * currency's scale. Never a float.
 */
function readThreshold(
  raw: unknown,
  currencies: ReadonlyMap<string, number>,
): Money {
  if (!isRecord(raw)) fail('invalid-alert-threshold');
  const { code, scale, minor } = raw;
  if (
    typeof code !== 'string' ||
    typeof scale !== 'number' ||
    typeof minor !== 'string' ||
    !MINOR.test(minor) ||
    BigInt(minor) <= 0n ||
    currencies.get(code) !== scale
  ) {
    fail('invalid-alert-threshold');
  }
  return { code, scale, minor };
}

/** `close` is told before a budget is spent, `over` from when it is. */
function isClose(value: unknown): value is number | null {
  return value === null || (isPercent(value) && value < 100);
}
function isOver(value: unknown): value is number | null {
  return value === null || (isPercent(value) && value >= 100);
}
function isPercent(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 200
  );
}

function readCategoryLevels(
  raw: unknown,
): BudgetLimitSettings['categories'] | null {
  if (!Array.isArray(raw) || raw.length > MAX_CATEGORY_LEVELS) return null;
  const levels = raw.flatMap((entry: unknown) =>
    isRecord(entry) &&
    typeof entry.categoryId === 'string' &&
    ID.test(entry.categoryId) &&
    isClose(entry.close)
      ? [{ categoryId: entry.categoryId, close: entry.close }]
      : [],
  );
  const ids = new Set(levels.map(({ categoryId }) => categoryId));
  return ids.size === raw.length ? levels : null;
}

/** Only what a change names, each part checked. */
function readBudgetChange(raw: unknown): Partial<BudgetLimitSettings> {
  if (!isRecord(raw)) fail('invalid-alert-settings');
  const { close, over, month, categories } = raw;
  const next: Partial<BudgetLimitSettings> = {};
  if (close !== undefined) {
    if (!isClose(close)) fail('invalid-alert-budget');
    next.close = close;
  }
  if (over !== undefined) {
    if (!isOver(over)) fail('invalid-alert-budget');
    next.over = over;
  }
  if (month !== undefined) {
    if (typeof month !== 'boolean') fail('invalid-alert-budget');
    next.month = month;
  }
  if (categories !== undefined) {
    next.categories =
      readCategoryLevels(categories) ?? fail('invalid-alert-budget');
  }
  return next;
}

function storedBudgetLimits(
  params: unknown,
): ProfileAlertSettings['budget.limit'] {
  const defaults = DEFAULTS['budget.limit'];
  const raw = isRecord(params) ? params : {};
  const close = isClose(raw.close) ? raw.close : defaults.close;
  const over = isOver(raw.over) ? raw.over : defaults.over;
  return {
    enabled: close !== null || over !== null,
    close,
    over,
    month: typeof raw.month === 'boolean' ? raw.month : defaults.month,
    categories: readCategoryLevels(raw.categories) ?? defaults.categories,
  };
}

function isTimezone(value: string) {
  if (value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Stored parameters back into settings; anything unreadable is the default. */
function storedThreshold(params: unknown): Money | null {
  if (!isRecord(params) || !isRecord(params.threshold)) return null;
  const { code, scale, minor } = params.threshold;
  return typeof code === 'string' &&
    typeof scale === 'number' &&
    typeof minor === 'string' &&
    MINOR.test(minor)
    ? { code, scale, minor }
    : null;
}

function storedAccounts(
  params: unknown,
): ProfileAlertSettings['balance.low']['accounts'] {
  if (!isRecord(params) || !Array.isArray(params.accounts)) return [];
  return params.accounts.flatMap(entry => {
    if (!isRecord(entry) || typeof entry.accountId !== 'string') return [];
    const threshold = storedThreshold(entry);
    return threshold ? [{ accountId: entry.accountId, threshold }] : [];
  });
}

/** How alerts reach a person: their stored settings, or the defaults. */
export function readPersonSettings(
  repository: Pick<AlertSettingsRepository, 'person'>,
  userId: string,
): PersonAlertSettings {
  return (
    repository.person(userId) ?? {
      timezone: null,
      summaryTime: DEFAULT_SUMMARY_TIME,
      quietHours: DEFAULT_QUIET_HOURS,
      lockScreen: 'detailed',
    }
  );
}

/** What a profile is told: its stored settings, or the defaults. */
export function readProfileSettings(
  repository: Pick<AlertSettingsRepository, 'typeSetting'>,
): ProfileAlertSettings {
  const large = repository.typeSetting('transaction.large');
  const low = repository.typeSetting('balance.low');
  return {
    'budget.limit': storedBudgetLimits(
      repository.typeSetting('budget.limit')?.params,
    ),
    'bill.attention': {
      enabled:
        repository.typeSetting('bill.attention')?.enabled ??
        DEFAULTS['bill.attention'].enabled,
    },
    'held.attention': {
      enabled:
        repository.typeSetting('held.attention')?.enabled ??
        DEFAULTS['held.attention'].enabled,
    },
    'transaction.large': {
      enabled: large?.enabled ?? DEFAULTS['transaction.large'].enabled,
      threshold:
        storedThreshold(large?.params) ??
        DEFAULTS['transaction.large'].threshold,
    },
    'balance.low': {
      enabled: low?.enabled ?? DEFAULTS['balance.low'].enabled,
      accounts: storedAccounts(low?.params),
    },
  };
}

export function createAlertSettingsService(
  repository: AlertSettingsRepository,
  deps: {
    /** This profile's accounts, to check ids and currencies against. */
    accounts: () => SettingsAccount[];
    /** Resolves a type's open alerts when it is turned off. */
    resolveType: (type: SwitchableType, now: number) => void;
  },
) {
  function profile() {
    return readProfileSettings(repository);
  }

  function person(userId: string): PersonAlertSettings {
    return readPersonSettings(repository, userId);
  }

  function readChange(
    raw: unknown,
    accounts: SettingsAccount[],
  ): AlertSettingsChange {
    if (!isRecord(raw)) fail('invalid-alert-settings');
    const currencies = new Map(
      accounts.map(a => [a.currency.code, a.currency.scale]),
    );
    const change: AlertSettingsChange = {};
    if (raw.profile !== undefined) {
      if (!isRecord(raw.profile)) fail('invalid-alert-settings');
      change.profile = {};
      for (const key of Object.keys(raw.profile)) {
        if (!SWITCHABLE_TYPES.some(type => type === key)) {
          fail('invalid-alert-type');
        }
      }
      const budget = raw.profile['budget.limit'];
      if (budget !== undefined) {
        change.profile['budget.limit'] = readBudgetChange(budget);
      }
      for (const type of SWITCH_ONLY) {
        const next = raw.profile[type];
        if (next === undefined) continue;
        if (!isRecord(next) || typeof next.enabled !== 'boolean') {
          fail('invalid-alert-settings');
        }
        change.profile[type] = { enabled: next.enabled };
      }
      const large = raw.profile['transaction.large'];
      if (large !== undefined) {
        if (!isRecord(large)) fail('invalid-alert-settings');
        const next: Partial<ProfileAlertSettings['transaction.large']> = {};
        if (large.enabled !== undefined) {
          if (typeof large.enabled !== 'boolean') {
            fail('invalid-alert-settings');
          }
          next.enabled = large.enabled;
        }
        if (large.threshold !== undefined) {
          next.threshold = readThreshold(large.threshold, currencies);
        }
        change.profile['transaction.large'] = next;
      }
      const low = raw.profile['balance.low'];
      if (low !== undefined) {
        if (!isRecord(low)) fail('invalid-alert-settings');
        const next: Partial<ProfileAlertSettings['balance.low']> = {};
        if (low.enabled !== undefined) {
          if (typeof low.enabled !== 'boolean') {
            fail('invalid-alert-settings');
          }
          next.enabled = low.enabled;
        }
        if (low.accounts !== undefined) {
          next.accounts = readWatched(low.accounts, accounts);
        }
        change.profile['balance.low'] = next;
      }
    }
    if (raw.person !== undefined) {
      if (!isRecord(raw.person)) fail('invalid-alert-settings');
      const next: Partial<PersonAlertSettings> = {};
      const { timezone, summaryTime, quietHours, lockScreen } = raw.person;
      if (quietHours !== undefined) {
        if (quietHours === null) {
          next.quietHours = null;
        } else if (
          !isRecord(quietHours) ||
          typeof quietHours.start !== 'string' ||
          typeof quietHours.end !== 'string' ||
          !isQuietTime(quietHours.start) ||
          !isQuietTime(quietHours.end) ||
          quietHours.start === quietHours.end
        ) {
          fail('invalid-alert-quiet-hours');
        } else {
          next.quietHours = { start: quietHours.start, end: quietHours.end };
        }
      }
      if (lockScreen !== undefined) {
        if (lockScreen !== 'detailed' && lockScreen !== 'generic') {
          fail('invalid-alert-lock-screen');
        }
        next.lockScreen = lockScreen;
      }
      if (timezone !== undefined) {
        if (typeof timezone !== 'string' || !isTimezone(timezone)) {
          fail('invalid-alert-timezone');
        }
        next.timezone = timezone;
      }
      if (summaryTime !== undefined) {
        if (
          typeof summaryTime !== 'string' ||
          !SUMMARY_TIME.test(summaryTime)
        ) {
          fail('invalid-alert-summary-time');
        }
        next.summaryTime = summaryTime;
      }
      change.person = next;
    }
    return change;
  }

  // Each watched account is this profile's own bank account, once, with a
  // threshold in its own currency.
  function readWatched(
    raw: unknown,
    accounts: SettingsAccount[],
  ): ProfileAlertSettings['balance.low']['accounts'] {
    if (!Array.isArray(raw) || raw.length > MAX_WATCHED_ACCOUNTS) {
      fail('invalid-alert-settings');
    }
    const byId = new Map(accounts.map(a => [a.id, a]));
    const seen = new Set<string>();
    return raw.map(entry => {
      if (!isRecord(entry)) fail('invalid-alert-settings');
      const { accountId } = entry;
      const account =
        typeof accountId === 'string' && ID.test(accountId)
          ? byId.get(accountId)
          : undefined;
      if (
        !account ||
        !LOW_BALANCE_ACCOUNTS.has(account.type) ||
        seen.has(account.id)
      ) {
        fail('invalid-alert-account');
      }
      seen.add(account.id);
      const threshold = readThreshold(
        entry.threshold,
        new Map([[account.currency.code, account.currency.scale]]),
      );
      return { accountId: account.id, threshold };
    });
  }

  // Off resolves the type's open alerts (they stay in Resolved for 30
  // days); on starts from now, so nothing from while it was off is raised.
  function saveType<T extends SwitchableType>(
    type: T,
    before: boolean,
    next: { enabled: boolean; params: unknown },
    now: number,
  ) {
    const stored = repository.typeSetting(type);
    const turnedOn = next.enabled && !before;
    repository.saveTypeSetting(
      type,
      {
        enabled: next.enabled,
        params: next.params,
        enabledAt: turnedOn ? now : (stored?.enabledAt ?? null),
      },
      now,
    );
    if (before && !next.enabled) deps.resolveType(type, now);
  }

  return {
    /** The profile's choices, with the defaults for what was never set. */
    profile,

    /** When each type was last turned on, if it was (epoch ms). */
    enabledAt(type: SwitchableType): number | null {
      return repository.typeSetting(type)?.enabledAt ?? null;
    },

    read(userId: string): AlertSettings {
      return { profile: profile(), person: person(userId) };
    },

    /**
     * Applies a change, all of it or none. Throws an error whose message is
     * one of `SETTINGS_REFUSALS` when any part is refused.
     */
    change(userId: string, raw: unknown, now: number): AlertSettings {
      const change = readChange(raw, deps.accounts());
      return repository.transaction(() => {
        const current = profile();
        const budget = change.profile?.['budget.limit'];
        if (budget) {
          const { enabled, ...params } = {
            ...current['budget.limit'],
            ...budget,
          };
          saveType(
            'budget.limit',
            enabled,
            { enabled: params.close !== null || params.over !== null, params },
            now,
          );
        }
        for (const type of SWITCH_ONLY) {
          const next = change.profile?.[type];
          if (!next) continue;
          saveType(
            type,
            current[type].enabled,
            { enabled: next.enabled, params: null },
            now,
          );
        }
        const large = change.profile?.['transaction.large'];
        if (large) {
          const next = { ...current['transaction.large'], ...large };
          saveType(
            'transaction.large',
            current['transaction.large'].enabled,
            { enabled: next.enabled, params: { threshold: next.threshold } },
            now,
          );
        }
        const low = change.profile?.['balance.low'];
        if (low) {
          const next = { ...current['balance.low'], ...low };
          saveType(
            'balance.low',
            current['balance.low'].enabled,
            { enabled: next.enabled, params: { accounts: next.accounts } },
            now,
          );
        }
        if (change.person) {
          repository.savePerson(
            userId,
            { ...person(userId), ...change.person },
            now,
          );
        }
        return { profile: profile(), person: person(userId) };
      });
    },
  };
}

export type AlertSettingsService = ReturnType<
  typeof createAlertSettingsService
>;
