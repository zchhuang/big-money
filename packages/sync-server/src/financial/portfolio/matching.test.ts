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
// Each security at its own broker, unless `brokers` says otherwise.
function joined(
  securities: Security[],
  {
    brokers = {},
    currencies = {},
  }: {
    brokers?: Record<string, string>;
    currencies?: Record<string, string>;
  } = {},
) {
  const ids = matchHoldings(securities, {
    connections: new Map(securities.map(({ id }) => [id, brokers[id] ?? id])),
    currencies: new Map(Object.entries(currencies)),
  });
  return securities.map(({ id }) => ids.get(id));
}

describe('matchHoldings', () => {
  it('joins the same ticker, type and currency under the security stored first', () => {
    expect(
      joined([
        security('a'),
        security('b', { ticker: 'fxidx' }),
        security('c'),
      ]),
    ).toEqual(['a', 'a', 'a']);
  });

  it('joins the same FIGI under different tickers', () => {
    expect(
      joined([
        security('a', { figi: 'FIGI-1', ticker: 'OLD' }),
        security('b', { figi: 'FIGI-1', ticker: 'NEW' }),
      ]),
    ).toEqual(['a', 'a']);
  });

  it.each([
    ['another type', { type: 'equity' }],
    ['another currency', { closePrice: { code: 'CAD', units: '1', scale: 0 } }],
    ['no known currency', { closePrice: null }],
    ['no ticker', { ticker: null }],
  ])('keeps a security with %s apart', (_case, patch) => {
    expect(joined([security('a'), security('b', patch)])).toEqual(['a', 'b']);
  });

  it('keeps one whose close went missing joined, by the currency of an earlier close', () => {
    expect(
      joined([security('a'), security('b', { closePrice: null })], {
        currencies: { b: 'USD' },
      }),
    ).toEqual(['a', 'a']);
  });

  it.each(['fixed income', 'derivative', 'other'])(
    'never joins two of type "%s" by ticker: they share their issuer\'s',
    type => {
      const bond = { ticker: 'T', type };
      expect(joined([security('a', bond), security('b', bond)])).toEqual([
        'a',
        'b',
      ]);
      const same = { ...bond, figi: 'FIGI-1' };
      expect(joined([security('a', same), security('b', same)])).toEqual([
        'a',
        'a',
      ]);
    },
  );

  it('never joins two by ticker at one broker, nor guesses which a third is', () => {
    expect(
      joined([security('a'), security('b'), security('c')], {
        brokers: { a: 'one', b: 'one' },
      }),
    ).toEqual(['a', 'b', 'c']);
  });

  it('never joins two at one broker through a third that changed its ticker', () => {
    const securities = [
      security('a', { figi: 'FIGI-1', ticker: 'OLD' }),
      security('b', { figi: 'FIGI-1', ticker: 'NEW' }),
      security('c', { ticker: 'NEW' }),
    ];
    const brokers = { a: 'one', b: 'two', c: 'one' };
    expect(joined(securities, { brokers })).toEqual(['a', 'a', 'c']);
    expect(joined([...securities].reverse(), { brokers })).toEqual([
      'c',
      'b',
      'b',
    ]);
  });

  it('does not guess between two FIGIs that share a ticker', () => {
    expect(
      joined([
        security('a', { figi: 'FIGI-1' }),
        security('b'),
        security('c', { figi: 'FIGI-2' }),
        security('d', { figi: 'FIGI-2' }),
      ]),
    ).toEqual(['a', 'b', 'c', 'c']);
  });

  it('joins one without a FIGI to the one FIGI its ticker has', () => {
    expect(joined([security('a'), security('b', { figi: 'FIGI-1' })])).toEqual([
      'a',
      'a',
    ]);
  });
});
