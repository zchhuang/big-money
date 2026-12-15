import { describe, expect, it } from 'vitest';

import { matchHoldings } from './matching';
import type { Security } from './models';

// docs/big-money/FINANCIAL_DATA.md, One security at several brokers.
function security(id: string, patch: Partial<Security> = {}): Security {
  return {
    id,
    name: `Fund ${id}`,
    ticker: 'FXIDX',
    figi: null,
    type: 'etf',
    subtype: null,
    isCashEquivalent: false,
    closePrice: { code: 'USD', units: '100', scale: 0 },
    closePriceAsOf: '2026-12-10',
    ...patch,
  };
}
function joined(...securities: Security[]) {
  return securities.map(({ id }) => matchHoldings(securities).get(id));
}

describe('matchHoldings', () => {
  it('joins the same ticker, type and currency under the security stored first', () => {
    expect(
      joined(security('a'), security('b', { ticker: 'fxidx' }), security('c')),
    ).toEqual(['a', 'a', 'a']);
  });

  it('joins the same FIGI under different tickers', () => {
    expect(
      joined(
        security('a', { figi: 'FIGI-1', ticker: 'OLD' }),
        security('b', { figi: 'FIGI-1', ticker: 'NEW' }),
      ),
    ).toEqual(['a', 'a']);
  });

  it.each([
    ['another type', { type: 'equity' }],
    ['another currency', { closePrice: { code: 'CAD', units: '1', scale: 0 } }],
    ['no known currency', { closePrice: null }],
    ['no ticker', { ticker: null }],
  ])('keeps a security with %s apart', (_case, patch) => {
    expect(joined(security('a'), security('b', patch))).toEqual(['a', 'b']);
  });

  it('does not guess between two FIGIs that share a ticker', () => {
    expect(
      joined(
        security('a', { figi: 'FIGI-1' }),
        security('b'),
        security('c', { figi: 'FIGI-2' }),
        security('d', { figi: 'FIGI-2' }),
      ),
    ).toEqual(['a', 'b', 'c', 'c']);
  });

  it('joins one without a FIGI to the one FIGI its ticker has', () => {
    expect(joined(security('a'), security('b', { figi: 'FIGI-1' }))).toEqual([
      'a',
      'a',
    ]);
  });
});
