import type { Handlers } from '#types/handlers';

/** Asks the open budget's engine, in this process. */
export type AskSend = <Name extends keyof Handlers>(
  name: Name,
  args?: Parameters<Handlers[Name]>[0],
) => Promise<Awaited<ReturnType<Handlers[Name]>>>;

/** How much the person lets an assistant see. Set by them, never by it. */
export type AskPrivacy = {
  /** Single transactions and payee names, not only totals. */
  rows: boolean;
  /** Accounts and banks appear as "Account 1" instead of by name. */
  hideAccounts: boolean;
};

/** One figure, in the currency the answer names. Null is unknown, not zero. */
export type Money = number | null;

export type Freshness = {
  /** When this copy of the budget last took the server's changes. */
  budgetSyncedAt: string | null;
  /**
   * `none`: nothing is connected. `unknown`: the server could not be asked.
   * Otherwise the connection that has waited longest.
   */
  banks:
    | 'none'
    | 'unknown'
    | { oldestRefreshAt: string | null; needAttention: number };
};

/** What every answer carries, whatever was asked. */
export type Answer<Data = unknown> = {
  today: string;
  period: { from: string; to: string } | null;
  currency: string;
  freshness: Freshness;
  /** What the figures leave out or cannot know, in plain words. */
  leftOut: string[];
  data: Data;
};

export type Answered<Data = unknown> = Pick<
  Answer<Data>,
  'period' | 'leftOut' | 'data'
>;

/** A question that cannot be answered as put; its text is safe to show. */
export function askError(message: string) {
  return Object.assign(new Error(message), { name: 'AskError' });
}

export function isAskError(error: unknown): error is Error {
  return error instanceof Error && error.name === 'AskError';
}
