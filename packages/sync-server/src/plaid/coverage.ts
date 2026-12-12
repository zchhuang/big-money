// What Plaid Investments returns for one Item, as counts, booleans and dates
// only: the W1.2 evidence of which accounts, holdings and history come
// through. It never holds an identifier, name, ticker, quantity or amount, so
// its output can be pasted into a PR or a note.
import {
  AccountSubtype,
  AccountType,
  InvestmentTransactionSubtype,
  InvestmentTransactionType,
  Products,
} from 'plaid/legacy';
import type { PlaidApi } from 'plaid/legacy';

import type { PlaidConfig } from './config';
import { plaidErrorCode } from './service';

type CoverageAccount = {
  account_id: string;
  type: string;
  subtype?: string | null;
};
type CoverageHolding = {
  account_id: string;
  quantity: number;
  cost_basis?: number | null;
  vested_quantity?: number | null;
  tax_lots?: { position_type?: string | null }[];
};
type CoverageSecurity = {
  type?: string | null;
  ticker_symbol?: string | null;
  figi?: string | null;
  close_price?: number | null;
  is_cash_equivalent?: boolean | null;
  option_contract?: object | null;
  fixed_income?: object | null;
};
type CoverageActivity = {
  account_id: string;
  date: string;
  type: string;
  subtype?: string | null;
};

export type InvestmentsCoverageInput = {
  accounts: CoverageAccount[];
  holdings: CoverageHolding[];
  securities: CoverageSecurity[];
  activity: CoverageActivity[];
  /** Plaid answered PRODUCT_NOT_READY on every try: history was loading. */
  notReady: boolean;
  fallbackItem: boolean | null;
  /** YYYY-MM-DD, the end of the history window. */
  today: string;
};

export type InvestmentsCoverage = ReturnType<typeof investmentsCoverage>;

// Plaid's documented values. Anything else could be free text from an
// institution, so it is printed as "other", never verbatim.
const SECURITY_TYPES = new Set([
  'cash',
  'cryptocurrency',
  'derivative',
  'equity',
  'etf',
  'fixed income',
  'loan',
  'mutual fund',
  'other',
]);
const ACCOUNT_TYPES = new Set<string>(Object.values(AccountType));
const ACCOUNT_SUBTYPES = new Set<string>(Object.values(AccountSubtype));
const ACTIVITY_TYPES = new Set<string>(
  Object.values(InvestmentTransactionType),
);
const ACTIVITY_SUBTYPES = new Set<string>(
  Object.values(InvestmentTransactionSubtype),
);

function known(allowed: Set<string>, value: string | null | undefined) {
  if (value == null) return '(none)';
  return allowed.has(value) ? value : 'other';
}

function tally(allowed: Set<string>, values: (string | null | undefined)[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    const key = known(allowed, value);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b)));
}

function span(dates: string[]) {
  const sorted = [...dates].sort();
  return { earliest: sorted[0] ?? null, latest: sorted.at(-1) ?? null };
}

// Whole calendar months from `from` to `to`, both YYYY-MM-DD.
function monthsBetween(from: string, to: string) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  // Plaid can date a row after the window's end; that is no history.
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
}

function isShort(holding: CoverageHolding) {
  return (
    holding.quantity < 0 ||
    (holding.tax_lots ?? []).some(lot => lot.position_type === 'SHORT')
  );
}

export function investmentsCoverage(input: InvestmentsCoverageInput) {
  const accounts = input.accounts
    .map(account => {
      const holdings = input.holdings.filter(
        holding => holding.account_id === account.account_id,
      );
      const activity = input.activity.filter(
        item => item.account_id === account.account_id,
      );
      const { earliest, latest } = span(activity.map(item => item.date));
      return {
        type: known(ACCOUNT_TYPES, account.type),
        subtype: known(ACCOUNT_SUBTYPES, account.subtype),
        holdings: holdings.length,
        withCostBasis: holdings.filter(h => h.cost_basis != null).length,
        withTaxLots: holdings.filter(h => (h.tax_lots ?? []).length > 0).length,
        withVestedQuantity: holdings.filter(h => h.vested_quantity != null)
          .length,
        shortPositions: holdings.filter(isShort).length,
        activity: activity.length,
        earliestActivity: earliest,
        latestActivity: latest,
      };
    })
    // Sorted by kind, not by Plaid's order, which follows the account list.
    .sort(
      (a, b) =>
        a.type.localeCompare(b.type) ||
        (a.subtype ?? '').localeCompare(b.subtype ?? ''),
    );

  const securities = input.securities;
  const { earliest, latest } = span(input.activity.map(item => item.date));
  return {
    accounts,
    securities: {
      total: securities.length,
      byType: tally(
        SECURITY_TYPES,
        securities.map(s => s.type),
      ),
      withClosePrice: securities.filter(s => s.close_price != null).length,
      withTicker: securities.filter(s => s.ticker_symbol).length,
      withFigi: securities.filter(s => s.figi).length,
      cashEquivalents: securities.filter(s => s.is_cash_equivalent).length,
      options: securities.filter(s => s.option_contract).length,
      fixedIncome: securities.filter(s => s.fixed_income).length,
    },
    activity: {
      total: input.activity.length,
      earliest,
      latest,
      monthsOfHistory: earliest ? monthsBetween(earliest, input.today) : null,
      byType: tally(
        ACTIVITY_TYPES,
        input.activity.map(item => item.type),
      ),
      bySubtype: tally(
        ACTIVITY_SUBTYPES,
        input.activity.map(item => item.subtype),
      ),
      notReady: input.notReady,
      fallbackItem: input.fallbackItem,
    },
  };
}

export type InvestmentsSandboxClient = Pick<
  PlaidApi,
  | 'linkTokenCreate'
  | 'sandboxPublicTokenCreate'
  | 'itemPublicTokenExchange'
  | 'investmentsHoldingsGet'
  | 'investmentsTransactionsGet'
  | 'itemRemove'
>;

type CheckOptions = {
  /** A Sandbox Studio custom user; Plaid's default user otherwise. */
  username?: string;
  /** YYYY-MM-DD; today by default. */
  today?: string;
  /** Pause before retrying a history that is not ready yet. */
  wait?: (ms: number) => Promise<void>;
};

// Plaid keeps up to two years of activity before the Item was first linked.
const HISTORY_YEARS = 2;
const PAGE = 500;
const READY_ATTEMPTS = 5;
// A guard against an API that never reaches its total: 50,000 rows.
const MAX_PAGES = 100;

// The same day `years` earlier; 29 February becomes 28 February.
function yearsBefore(date: string, years: number) {
  const [y, m, d] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y - years, m, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${y - years}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Links a disposable Sandbox investments Item, reports what it returns and
 * removes it. Sandbox only: it refuses any other environment before a
 * request, so it never starts a billed product.
 */
export async function checkPlaidInvestmentsSandbox(
  client: InvestmentsSandboxClient,
  config: PlaidConfig,
  options: CheckOptions = {},
): Promise<InvestmentsCoverage> {
  if (config.environment !== 'sandbox') throw new Error('sandbox-only');
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const wait =
    options.wait ??
    ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));

  await client.linkTokenCreate({
    client_name: 'Know Thy Wealth',
    language: 'en',
    country_codes: config.countryCodes,
    user: { client_user_id: 'big-money-sandbox-check' },
    products: [Products.Investments],
    hosted_link: {},
  });
  const created = await client.sandboxPublicTokenCreate({
    institution_id: 'ins_109508',
    initial_products: [Products.Investments],
    ...(options.username
      ? { options: { override_username: options.username } }
      : {}),
  });
  const exchanged = await client.itemPublicTokenExchange({
    public_token: created.data.public_token,
  });
  const access_token = exchanged.data.access_token;
  try {
    const { data: held } = await client.investmentsHoldingsGet({
      access_token,
    });
    const activity: CoverageActivity[] = [];
    let notReady = false;
    let fallbackItem: boolean | null = null;
    for (let attempt = 1; ; attempt++) {
      try {
        activity.length = 0;
        let pages = 0;
        for (let offset = 0; ;) {
          const { data } = await client.investmentsTransactionsGet({
            access_token,
            start_date: yearsBefore(today, HISTORY_YEARS),
            end_date: today,
            options: { count: PAGE, offset },
          });
          fallbackItem = data.is_investments_fallback_item ?? null;
          activity.push(...data.investment_transactions);
          offset += data.investment_transactions.length;
          if (++pages > MAX_PAGES) throw new Error('too-many-pages');
          if (
            offset >= data.total_investment_transactions ||
            data.investment_transactions.length === 0
          ) {
            break;
          }
        }
        notReady = false;
        break;
      } catch (error) {
        if (plaidErrorCode(error) !== 'PRODUCT_NOT_READY') throw error;
        notReady = true;
        if (attempt === READY_ATTEMPTS) {
          // Rows from a read that never finished are not reported.
          activity.length = 0;
          fallbackItem = null;
          break;
        }
        await wait(2_000 * attempt);
      }
    }
    return investmentsCoverage({
      accounts: held.accounts,
      holdings: held.holdings,
      securities: held.securities,
      activity,
      notReady,
      fallbackItem,
      today,
    });
  } finally {
    // A cleanup failure fails the check too; callers print safe codes only.
    await client.itemRemove({ access_token });
  }
}
