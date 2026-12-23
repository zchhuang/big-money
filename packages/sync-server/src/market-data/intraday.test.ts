import { newYorkDay, newYorkTime } from './clock';
import { resampleSession, sessionOf, shapeIntraday } from './intraday';
import type { MarketIntradayBar } from './models';
import { usd } from './testing';

// Five-minute bars of invented sessions. Tuesday 2026-12-15 and Wednesday
// 2026-12-16 are in New York's winter time (UTC-5): 9:30 is 14:30 UTC.
function session(day: string, closes: string[]): MarketIntradayBar[] {
  const opens = newYorkTime(day, '09:30');
  return closes.map((close, index) => ({
    time: new Date(opens + index * 5 * 60_000).toISOString(),
    open: usd(close),
    high: usd(close),
    low: usd(close),
    close: usd(close),
  }));
}

const TUESDAY = session('2026-12-15', ['99', '99.5', '100']);
const WEDNESDAY = session('2026-12-16', ['100.5', '101', '100.8', '101.2']);
const WEDNESDAY_NOON = Date.parse('2026-12-16T17:00:00Z');
const WEDNESDAY_EVENING = Date.parse('2026-12-17T01:00:00Z');

describe('the New York clock', () => {
  it('finds 9:30 in winter and summer time', () => {
    expect(new Date(newYorkTime('2026-12-16', '09:30')).toISOString()).toBe(
      '2026-12-16T14:30:00.000Z',
    );
    expect(new Date(newYorkTime('2026-07-15', '09:30')).toISOString()).toBe(
      '2026-07-15T13:30:00.000Z',
    );
    expect(newYorkDay(Date.parse('2026-12-17T03:00:00Z'))).toBe('2026-12-16');
  });
});

describe('intraday ranges', () => {
  it('draws the latest session for 1D, from the stored close before it', () => {
    const shaped = shapeIntraday(
      [...TUESDAY, ...WEDNESDAY],
      '1d',
      WEDNESDAY_NOON,
      day => (day === '2026-12-15' ? usd('100.1') : null),
    );
    expect(shaped.sessions).toEqual([sessionOf('2026-12-16')]);
    expect(shaped.sessions[0]).toEqual({
      day: '2026-12-16',
      opensAt: '2026-12-16T14:30:00.000Z',
      closesAt: '2026-12-16T21:00:00.000Z',
    });
    expect(shaped.bars).toEqual(WEDNESDAY);
    expect(shaped.previousClose).toEqual(usd('100.1'));
    expect(shaped.isOpen).toBe(true);
    expect(shaped.intervalMinutes).toBe(5);
  });

  it('falls back to the last price of the session before, and shows the last session once closed', () => {
    const shaped = shapeIntraday(
      [...TUESDAY, ...WEDNESDAY],
      '1d',
      WEDNESDAY_EVENING,
      () => null,
    );
    expect(shaped.previousClose).toEqual(usd('100'));
    expect(shaped.isOpen).toBe(false);
  });

  it('draws up to five sessions for 5D, in 30-minute bars', () => {
    const shaped = shapeIntraday(
      [...TUESDAY, ...WEDNESDAY],
      '5d',
      WEDNESDAY_EVENING,
      () => null,
    );
    expect(shaped.sessions.map(({ day }) => day)).toEqual([
      '2026-12-15',
      '2026-12-16',
    ]);
    expect(shaped.intervalMinutes).toBe(30);
    // No session before the first: nothing to measure from.
    expect(shaped.previousClose).toBeNull();
    expect(shaped.bars).toEqual([
      {
        time: '2026-12-15T14:30:00.000Z',
        open: usd('99'),
        high: usd('100'),
        low: usd('99'),
        close: usd('100'),
      },
      {
        time: '2026-12-16T14:30:00.000Z',
        open: usd('100.5'),
        high: usd('101.2'),
        low: usd('100.5'),
        close: usd('101.2'),
      },
    ]);
  });

  it('leaves out bars outside the regular session', () => {
    const early = {
      ...WEDNESDAY[0],
      time: '2026-12-16T14:00:00.000Z',
    };
    const late = { ...WEDNESDAY[0], time: '2026-12-16T21:00:00.000Z' };
    const shaped = shapeIntraday(
      [early, ...WEDNESDAY, late],
      '1d',
      WEDNESDAY_EVENING,
      () => null,
    );
    expect(shaped.bars).toEqual(WEDNESDAY);
  });

  it('resamples from the opening, each bar dated when its stretch began', () => {
    const bars = session(
      '2026-12-16',
      Array.from({ length: 7 }, (_, i) => String(100 + i)),
    );
    expect(
      resampleSession(bars, sessionOf('2026-12-16'), 30).map(bar => [
        bar.time,
        bar.close,
      ]),
    ).toEqual([
      ['2026-12-16T14:30:00.000Z', usd('105')],
      ['2026-12-16T15:00:00.000Z', usd('106')],
    ]);
  });
});
