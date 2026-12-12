import { post } from '#server/post';
import type { PortfolioAccountDetail, PortfolioOverview } from '#types/models';

import { session, settle } from './session';
import type { FinancialResult } from './session';

// The portfolio screens' reads (W5.1): the sync server values each
// investment account and checks it against the broker; the app only asks.

async function request<T>(path: string): Promise<FinancialResult<T>> {
  const current = await session();
  if ('error' in current) return current;
  return settle<T>(() =>
    post(current.server.FINANCIAL_SERVER + path, {}, current.headers),
  );
}

/** Every investment account of the profile, valued, with totals. */
export async function getPortfolioOverview() {
  return request<PortfolioOverview>('/portfolio/overview');
}

/** One investment account's holdings and value history. */
export async function getPortfolioAccount({ id }: { id: string }) {
  return request<PortfolioAccountDetail>(
    `/portfolio/accounts/${encodeURIComponent(id)}`,
  );
}
