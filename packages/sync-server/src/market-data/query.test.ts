import type { ProviderBar } from './models';
import { missingTradingDays, resample, summarize } from './query';
import { fixtureBar, usd } from './testing';

// Hand-made days: a dividend on 2026-12-07 makes the adjusted close differ
// from the close, and 2026-12-03 is missing.
function bar(day: string, close: string, adjClose = close): ProviderBar {
  return { ...fixtureBar(day, close), adjClose: usd(adjClose) };
}
const DAYS = [
  bar('2026-11-30', '100'),
  bar('2026-12-01', '110'),
  bar('2026-12-02', '99'),
  bar('2026-12-04', '105'),
  bar('2026-12-07', '120', '121'),
  bar('2026-12-08', '90', '90.75'),
];

describe('a stored history read as weeks and months', () => {
  it('keeps the first open, the extremes, the last closes and the volume', () => {
    expect(resample(DAYS, 'weekly')).toEqual([
      {
        day: '2026-12-04',
        open: usd('100'),
        high: usd('110'),
        low: usd('99'),
        close: usd('105'),
        adjClose: usd('105'),
        volume: 4000,
      },
      {
        day: '2026-12-08',
        open: usd('120'),
        high: usd('120'),
        low: usd('90'),
        close: usd('90'),
        adjClose: usd('90.75'),
        volume: 2000,
      },
    ]);
    expect(
      resample(DAYS, 'monthly').map(({ day, close, high }) => [
        day,
        close,
        high,
      ]),
    ).toEqual([
      ['2026-11-30', usd('100'), usd('100')],
      ['2026-12-08', usd('90'), usd('120')],
    ]);
    expect(resample(DAYS, 'daily')).toBe(DAYS);
  });

  it('names the trading days with no bar, leaving weekends and holidays out', () => {
    expect(missingTradingDays(DAYS, '2026-11-26', '2026-12-08')).toEqual([
      // 26 November is Thanksgiving.
      '2026-11-27',
      '2026-12-03',
    ]);
    // A day the exchange closed for a funeral is not missing.
    expect(missingTradingDays([], '2025-01-08', '2025-01-10')).toEqual([
      '2025-01-08',
      '2025-01-10',
    ]);
  });
});

describe('figures of a stored history', () => {
  it('works out the returns, the largest fall and the extremes by hand', () => {
    expect(summarize(DAYS)).toEqual({
      first: { day: '2026-11-30', close: usd('100'), adjClose: usd('100') },
      last: { day: '2026-12-08', close: usd('90'), adjClose: usd('90.75') },
      days: 6,
      // 90 / 100 - 1
      priceReturnPct: -10,
      // 90.75 / 100 - 1, the dividend counted
      totalReturnPct: -9.25,
      annualizedReturnPct: null,
      // From 121 on 7 December to 90.75 the next day: 90.75 / 121 = 0.75.
      // The fall from 110 to 99 (-10%) is smaller.
      maxDrawdown: { pct: -25, peak: '2026-12-07', trough: '2026-12-08' },
      highestClose: { day: '2026-12-07', close: usd('120') },
      lowestClose: { day: '2026-12-08', close: usd('90') },
    });
  });

  it('gives a yearly rate over a year or more, and nothing without bars', () => {
    // Four years to the day (1,461 days with the leap day): 1.1^4 = 1.4641.
    const figures = summarize([
      bar('2020-01-02', '100'),
      bar('2024-01-02', '146.41'),
    ]);
    expect(figures).toMatchObject({
      totalReturnPct: 46.41,
      annualizedReturnPct: 10,
      maxDrawdown: null,
    });
    expect(summarize([])).toBeNull();
  });
});
