// Public market prices kept on the server (W5.8, MARKET_DATA.md): a ticker's
// history and its figures, and the tickers stored. Read with a read-only key,
// so the server asks no provider: what is not stored yet is said, not fetched.
import type {
  MarketHistory,
  MarketHistoryRange,
  MarketInterval,
  PortfolioPrice,
} from '#types/models';

import type { AskBudget } from './budget';
import { askError } from './models';
import type { Answered } from './models';
import { cleanText } from './text';

export const MARKET_RANGES = [
  '1m',
  '3m',
  '6m',
  'ytd',
  '1y',
  '5y',
  'max',
] as const satisfies readonly MarketHistoryRange[];
export const MARKET_INTERVALS = [
  'daily',
  'weekly',
  'monthly',
] as const satisfies readonly MarketInterval[];

/** Closes listed for one ticker; the figures cover every day. */
const MAX_CLOSES = 120;
const MAX_MISSING_NAMED = 10;

/** A price for reading; the server keeps it exact. */
function toNumber(price: PortfolioPrice): number {
  return Number(price.units) / 10 ** price.scale;
}

function isNotStored(reason: string) {
  return (
    reason === 'market-data-not-stored' || reason === 'market-data-not-found'
  );
}

function describeHistory(
  history: MarketHistory,
  leftOut: string[],
  askedFrom: string | undefined,
) {
  const { instrument, summary } = history;
  const symbol = instrument.symbol;
  const closes = history.bars.map(bar => ({
    date: bar.day,
    close: toNumber(bar.close),
    adjustedClose: toNumber(bar.adjClose),
  }));
  if (closes.length > MAX_CLOSES) {
    leftOut.push(
      `${symbol}: only the last ${MAX_CLOSES} of ${closes.length} ${history.interval} closes are listed; the figures cover them all. Ask for a longer interval to see more.`,
    );
  }
  if (history.missingDayCount > 0) {
    const named = history.missingDays.slice(0, MAX_MISSING_NAMED);
    const more = history.missingDayCount - named.length;
    leftOut.push(
      `${symbol}: ${history.missingDayCount} trading day(s) have no stored price: ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
    );
  }
  if (askedFrom && history.historyStart && history.historyStart > askedFrom) {
    leftOut.push(`${symbol}: its history begins on ${history.historyStart}.`);
  }
  if (history.stale) {
    leftOut.push(
      `${symbol}: the provider could not be asked; these are the stored prices.`,
    );
  }
  return {
    ticker: symbol,
    name: cleanText(instrument.name),
    type: instrument.assetType,
    currency: summary?.last.close.code ?? history.bars[0]?.close.code ?? null,
    from: history.from,
    to: history.to,
    storedThrough: history.through,
    interval: history.interval,
    figures: summary && {
      firstClose: {
        date: summary.first.day,
        close: toNumber(summary.first.close),
      },
      lastClose: {
        date: summary.last.day,
        close: toNumber(summary.last.close),
      },
      tradingDays: summary.days,
      totalReturnPct: summary.totalReturnPct,
      priceReturnPct: summary.priceReturnPct,
      annualizedReturnPct: summary.annualizedReturnPct,
      maxDrawdown: summary.maxDrawdown,
      highestClose: {
        date: summary.highestClose.day,
        close: toNumber(summary.highestClose.close),
      },
      lowestClose: {
        date: summary.lowestClose.day,
        close: toNumber(summary.lowestClose.close),
      },
    },
    closes: closes.slice(-MAX_CLOSES),
  };
}

function tickersOf(value: string): string[] {
  return [
    ...new Set(
      value
        .split(',')
        .map(ticker => ticker.trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

/**
 * The stored daily prices of one to five tickers over the same days, with
 * returns, the largest fall and the extremes worked out by the server.
 */
export async function marketHistory(
  budget: AskBudget,
  {
    tickers = '',
    from,
    to,
    range,
    interval = 'monthly',
  }: {
    /** Required: `checkArguments` refuses a question without it. */
    tickers?: string;
    from?: string;
    to?: string;
    range?: MarketHistoryRange;
    interval?: MarketInterval;
  },
): Promise<Answered> {
  const symbols = tickersOf(tickers);
  if (symbols.length === 0) throw askError('Name at least one ticker.');
  if (from && to && from > to) throw askError('"from" is after "to".');
  const leftOut: string[] = [];
  const histories = [];
  for (const symbol of symbols) {
    const result = await budget.send('market-data-history', {
      symbol,
      ...(from ? { from } : { range: range ?? '5y' }),
      ...(to ? { to } : {}),
      interval,
      refresh: false,
    });
    if ('error' in result) {
      if (isNotStored(result.error)) {
        leftOut.push(
          `${symbol}: no prices are stored for it yet. Looking it up in the app, or "actual market history ${symbol}" with a login, fetches its whole history.`,
        );
        continue;
      }
      if (result.error === 'market-data-no-key') {
        throw askError(
          'No market data: no Tiingo key is saved. One is added in Settings, under Market data.',
        );
      }
      if (result.error === 'market-data-invalid') {
        throw askError(`"${symbol}" is not a ticker, or the days are wrong.`);
      }
      throw askError('The server could not give market prices.');
    }
    histories.push(describeHistory(result.data, leftOut, from));
  }
  const byDay = (a: string, b: string) => a.localeCompare(b);
  const froms = histories.flatMap(({ from }) => (from ? [from] : []));
  const tos = histories.flatMap(({ to }) => (to ? [to] : []));
  froms.sort(byDay);
  tos.sort(byDay);
  return {
    period:
      froms.length && tos.length
        ? { from: froms[0], to: tos[tos.length - 1] }
        : null,
    leftOut: [
      'Public prices kept on the server, read as stored: nothing was fetched for this answer. Each night the server adds the newest closes of every stored ticker.',
      'Returns are from the first close to the last of the days given. totalReturnPct uses the close adjusted for splits and dividends (dividends reinvested); priceReturnPct leaves dividends out.',
      'Prices are in the currency given with each ticker, not the budget\u2019s.',
      ...leftOut,
    ],
    data: { tickers: histories },
  };
}

/** Tickers already kept on the server whose ticker or name matches. */
export async function marketSearch(
  budget: AskBudget,
  { query = '' }: { query?: string },
): Promise<Answered> {
  if (query.trim() === '') throw askError('Name a ticker or words to find.');
  const result = await budget.send('market-data-search', { query });
  if ('error' in result) {
    if (result.error === 'market-data-no-key') {
      throw askError(
        'No market data: no Tiingo key is saved. One is added in Settings, under Market data.',
      );
    }
    throw askError('The server could not search market data.');
  }
  const { instruments, source } = result.data;
  return {
    period: null,
    leftOut: [
      ...(source === 'stored'
        ? [
            'Only tickers already kept on the server are searched. Any US stock, ETF or mutual fund can be found and fetched in the app.',
          ]
        : []),
    ],
    data: {
      tickers: instruments.map(instrument => ({
        ticker: instrument.symbol,
        name: cleanText(instrument.name),
        type: instrument.assetType,
        exchange: cleanText(instrument.exchange),
        isActive: instrument.isActive,
      })),
    },
  };
}
