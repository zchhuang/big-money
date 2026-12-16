import { post } from '#server/post';
import type {
  PortfolioAccountDetail,
  PortfolioHoldingDetail,
  PortfolioHoldings,
  PortfolioOverview,
} from '#types/models';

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

/** The overview with every position, and the value of them all over time. */
export async function getPortfolioHoldings() {
  return request<PortfolioHoldings>('/portfolio/holdings');
}

/** One investment account's holdings and value history. */
export async function getPortfolioAccount({ id }: { id: string }) {
  return request<PortfolioAccountDetail>(
    `/portfolio/accounts/${encodeURIComponent(id)}`,
  );
}

/** One security at every investment account that holds it. */
export async function getPortfolioHolding({ id }: { id: string }) {
  return request<PortfolioHoldingDetail>(
    `/portfolio/holdings/${encodeURIComponent(id)}`,
  );
}

/**
 * Loads an invented investor into the profile, for screenshots
 * and tests of the portfolio screens. Its one caller is `/dev/demo`, which
 * only dev and e2e builds have; only a dev or e2e server has the route
 * (`allowsFixtureData`), and any other answers not found. (The worker cannot
 * tell a dev build itself: its `process.env` is empty.)
 */
export async function loadPortfolioFixture() {
  return request<null>('/dev/portfolio-fixture');
}
