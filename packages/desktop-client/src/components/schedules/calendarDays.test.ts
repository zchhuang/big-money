import { describe, expect, it } from 'vitest';

import { getCalendarWeeks, moveByKey, moveToMonth } from './calendarDays';

describe('the weeks of a month', () => {
  it('start on the day the person chose', () => {
    // 1 December 2026 is a Tuesday.
    expect(getCalendarWeeks('2026-12', 0)[0].slice(0, 3)).toEqual([
      null,
      null,
      '2026-12-01',
    ]);
    expect(getCalendarWeeks('2026-12', 1)[0].slice(0, 2)).toEqual([
      null,
      '2026-12-01',
    ]);
  });

  it('hold every day once, in as many weeks as it takes', () => {
    // 28 days from a Monday, and 31 days that reach a sixth week.
    expect(getCalendarWeeks('2027-02', 1)).toHaveLength(4);
    const august = getCalendarWeeks('2026-08', 0);
    expect(august).toHaveLength(6);
    expect(august.flat().filter(day => day != null)).toHaveLength(31);
    expect(august.at(-1)?.slice(0, 3)).toEqual([
      '2026-08-30',
      '2026-08-31',
      null,
    ]);
  });
});

it.each([
  ['ArrowLeft', '2027-01-01', '2026-12-31'],
  ['ArrowRight', '2026-12-31', '2027-01-01'],
  ['ArrowUp', '2026-12-15', '2026-12-08'],
  ['ArrowDown', '2026-12-28', '2027-01-04'],
  // A Tuesday, in a week that starts on Monday.
  ['Home', '2026-12-15', '2026-12-14'],
  ['End', '2026-12-15', '2026-12-20'],
  ['PageUp', '2026-12-31', '2026-11-30'],
  ['PageDown', '2027-01-31', '2027-02-28'],
  ['Tab', '2026-12-15', null],
])('%s goes from %s to %s', (key, from, to) => {
  expect(moveByKey(from, key, 1)).toBe(to);
});

it('keeps the day when the calendar turns, where the month has it', () => {
  expect(moveToMonth('2026-12-15', '2027-02')).toBe('2027-02-15');
  expect(moveToMonth('2026-12-30', '2027-02')).toBe('2027-02-28');
});
