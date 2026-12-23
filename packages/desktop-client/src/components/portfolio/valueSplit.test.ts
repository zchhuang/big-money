import type { PortfolioHistoryPoint } from '@actual-app/core/types/models';
import { describe, expect, it } from 'vitest';

import { isStale, pointsInRange, splitChange, valuePoints } from './valueSplit';

function dayBefore(date: string) {
  return new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);
}
/** `added` counts from the day before, or from `since`. */
function point(
  date: string,
  value: number | null,
  added: number | null = 0,
  {
    started = 0,
    unknownValues = 0,
    since = dayBefore(date),
  }: {
    started?: number | null;
    unknownValues?: number;
    since?: string;
  } = {},
): PortfolioHistoryPoint {
  const usd = (minor: number) => ({
    code: 'USD',
    scale: 2,
    minor: String(minor),
  });
  return {
    date,
    value: value === null ? null : usd(value),
    unknownValues,
    added: added === null ? null : usd(added),
    addedSince: added === null ? null : since,
    started: started === null ? null : usd(started),
  };
}

describe('splitChange', () => {
  it("is the market's, what was added, and what was connected", () => {
    expect(
      splitChange([
        point('2026-12-01', 1000, null),
        point('2026-12-02', 1650, 500),
        point('2026-12-03', 3600, -100, { started: 2000 }),
      ]),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-03',
      parts: { market: 200n, added: 400n, started: 2000n },
    });
  });

  it('ends on the last day its activity was read for', () => {
    expect(
      splitChange([
        point('2026-12-01', 1000, null),
        point('2026-12-02', 1650, 500),
        point('2026-12-03', 9000, null),
      ]),
    ).toEqual({
      from: '2026-12-01',
      to: '2026-12-02',
      parts: { market: 150n, added: 500n, started: 0n },
    });
  });

  it.each([
    ['no activity at all', [null, null], [0, 0]],
    ['a holding with a value at one end only', [100, 100], [1, 0]],
  ])('is unknown after %s', (_, [second, third], [before, after]) => {
    const points = [
      point('2026-12-01', 1000, null, { unknownValues: before }),
      point('2026-12-02', 1100, second, { unknownValues: before }),
      point('2026-12-03', 1200, third, { unknownValues: after }),
    ];
    expect(splitChange(points)?.parts).toBeNull();
  });

  it('counts a trade that settled late as one period', () => {
    const points = [
      point('2026-12-01', 1000, null),
      // Shares bought for 400 are here, and their cash has not gone yet.
      point('2026-12-02', 1410, null),
      point('2026-12-03', 1520, 500, { since: '2026-12-01' }),
    ];
    expect(splitChange(points)).toEqual({
      from: '2026-12-01',
      to: '2026-12-03',
      parts: { market: 20n, added: 500n, started: 0n },
    });
    expect(valuePoints(points).map(({ putIn }) => putIn)).toEqual([
      1000n,
      null,
      1500n,
    ]);
  });

  it('starts after a change nobody explained, and says from which day', () => {
    const points = [
      point('2026-12-01', 1000, null),
      point('2026-12-02', 1100, 100),
      point('2026-12-03', 9000, null),
      point('2026-12-04', 9100, 60),
    ];
    expect(splitChange(points)).toEqual({
      from: '2026-12-03',
      to: '2026-12-04',
      parts: { market: 40n, added: 60n, started: 0n },
    });
    expect(valuePoints(points).map(({ putIn }) => putIn)).toEqual([
      null,
      null,
      9000n,
      9060n,
    ]);
  });
});

it('takes seven days, from the value held when they began', () => {
  const points = [
    point('2026-12-05', 1000, null),
    point('2026-12-10', 1200, 100, { since: '2026-12-05' }),
    point('2026-12-15', 1250, 0, { since: '2026-12-10' }),
  ];
  const week = pointsInRange(points, '1W', '2026-12-15');
  expect(week.map(({ date }) => date)).toEqual([
    '2026-12-08',
    '2026-12-10',
    '2026-12-15',
  ]);
  expect(splitChange(week)?.parts).toMatchObject({ market: 150n, added: 100n });
});

it('starts after an account whose first value is unknown', () => {
  // The second account turns out to hold 5,000: nobody gained it.
  const points = [
    point('2026-12-01', 1000, null),
    point('2026-12-02', 1000, 0, { started: null, unknownValues: 1 }),
    point('2026-12-03', 6000, 0),
  ];
  expect(splitChange(points)).toMatchObject({
    from: '2026-12-02',
    parts: null,
  });
});

it('starts a range from the value held when it began', () => {
  const points = [
    point('2026-10-01', 900, null),
    point('2026-11-03', 1000, 50, { since: '2026-10-01' }),
    point('2026-12-01', 1100, 60, { since: '2026-11-03' }),
    point('2026-12-10', 1200, 70, { since: '2026-12-01' }),
  ];
  const month = pointsInRange(points, '1M', '2026-12-10');
  expect(month.map(({ date, value }) => [date, value?.minor])).toEqual([
    ['2026-11-10', '1000'],
    ['2026-12-01', '1100'],
    ['2026-12-10', '1200'],
  ]);
  // The 50 added before the range is not counted in it.
  expect(splitChange(month)?.parts).toMatchObject({ added: 130n, market: 70n });
  expect(pointsInRange(points, 'All', '2026-12-10')).toHaveLength(4);
});

it('does not count a period that began before the range', () => {
  const points = [
    point('2026-10-01', 900, null),
    point('2026-11-03', 5000, null),
    point('2026-12-01', 1100, 60, { since: '2026-10-01' }),
    point('2026-12-10', 1200, 70, { since: '2026-12-01' }),
  ];
  expect(splitChange(pointsInRange(points, '1M', '2026-12-10'))).toEqual({
    from: '2026-12-01',
    to: '2026-12-10',
    parts: { market: 30n, added: 70n, started: 0n },
  });
});

it('stops the money put in where it stops being known', () => {
  expect(
    valuePoints([
      point('2026-12-01', 1000, null),
      point('2026-12-02', 1650, 500),
      point('2026-12-03', 1700, null),
      point('2026-12-04', null, null),
    ]).map(({ value, putIn }) => [value, putIn]),
  ).toEqual([
    [1000n, 1000n],
    [1650n, 1500n],
    [1700n, null],
    [null, null],
  ]);
});

it('counts a range back from today, not from the last read', () => {
  const points = [
    point('2026-10-01', 900, null),
    point('2026-11-03', 1000, 50, { since: '2026-10-01' }),
    point('2026-12-01', 1100, 60, { since: '2026-11-03' }),
  ];
  expect(
    pointsInRange(points, '1M', '2026-12-31').map(({ date, value }) => [
      date,
      value?.minor,
    ]),
  ).toEqual([
    ['2026-11-30', '1000'],
    ['2026-12-01', '1100'],
  ]);
  // Nothing read in the range: the last read is all there is.
  expect(
    pointsInRange(points, '1M', '2027-03-01').map(({ date }) => date),
  ).toEqual(['2026-12-01']);
});

it('says a last read is stale after five days', () => {
  expect(isStale('2026-12-10', '2026-12-14')).toBe(false);
  expect(isStale('2026-12-10', '2026-12-15')).toBe(false);
  expect(isStale('2026-12-10', '2026-12-16')).toBe(true);
});

it('leaves a gap, not a dip, on a day a holding had no value', () => {
  const line = valuePoints([
    point('2026-12-01', 1000, null),
    // A holding worth 400 lost its price: the 600 left is not a fall.
    point('2026-12-02', 600, 0, { unknownValues: 1 }),
    point('2026-12-03', 1010, 0),
  ]);
  expect(line.map(({ value, isPartial }) => [value, isPartial])).toEqual([
    [1000n, false],
    [null, true],
    [1010n, false],
  ]);
});

it('draws a holding that never has a value out of every day alike', () => {
  const line = valuePoints([
    point('2026-12-01', 1000, null, { unknownValues: 1 }),
    point('2026-12-02', 1020, 0, { unknownValues: 1 }),
    point('2026-12-03', 700, 0, { unknownValues: 2 }),
  ]);
  expect(line.map(({ value }) => value)).toEqual([1000n, 1020n, null]);
});
