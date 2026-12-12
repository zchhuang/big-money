import { describe, expect, it } from 'vitest';

import {
  backfillRead,
  coveredAfterRead,
  historyTarget,
  isActivityWindow,
  removalRange,
  trailingRead,
} from './activity-window';

const readAt = '2026-12-11T12:00:00.000Z';
const span = { from: '2026-11-01', to: '2026-11-30', readAt };

describe('coveredAfterRead', () => {
  it.each([
    [
      'nothing stored: the read',
      null,
      ['2026-12-01', '2026-12-11'],
      ['2026-12-01', '2026-12-11'],
    ],
    [
      'a read the day after: joined',
      span,
      ['2026-12-01', '2026-12-11'],
      ['2026-11-01', '2026-12-11'],
    ],
    [
      'a read the day before: joined',
      span,
      ['2026-10-01', '2026-10-31'],
      ['2026-10-01', '2026-11-30'],
    ],
    [
      'a read inside: unchanged',
      span,
      ['2026-11-10', '2026-11-12'],
      ['2026-11-01', '2026-11-30'],
    ],
    [
      'one day apart: replaced',
      span,
      ['2026-12-02', '2026-12-11'],
      ['2026-12-02', '2026-12-11'],
    ],
    [
      'across a leap day: joined',
      { ...span, from: '2028-01-01', to: '2028-02-28' },
      ['2028-02-29', '2028-03-10'],
      ['2028-01-01', '2028-03-10'],
    ],
  ])('%s', (_, stored, [from, to], [wantFrom, wantTo]) => {
    expect(coveredAfterRead(stored, { from, to }, 'later')).toEqual({
      from: wantFrom,
      to: wantTo,
      readAt: 'later',
    });
  });
});

describe('trailingRead', () => {
  it.each([
    [
      'nothing read yet',
      null,
      '2026-12-11T00:30:00Z',
      { from: '2026-11-11', to: '2026-12-11' },
    ],
    ['read under 20 hours ago', span, '2026-12-12T07:59:59Z', null],
    [
      'read 20 hours ago',
      span,
      '2026-12-12T08:00:00Z',
      { from: '2026-11-12', to: '2026-12-12' },
    ],
  ])('%s', (_, stored, now, want) => {
    expect(trailingRead(stored, new Date(now))).toEqual(want);
  });
});

describe('isActivityWindow', () => {
  it.each([
    [span, true],
    [{ ...span, from: '2026-12-01' }, false],
    [{ ...span, to: '2026-02-30' }, false],
    [{ ...span, readAt: 'soon' }, false],
    [null, false],
  ])('%j is a window: %s', (value, want) => {
    expect(isActivityWindow(value)).toBe(want);
  });
});

describe('removalRange', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  it.each([
    [
      'the trailing read',
      ['2026-11-11', '2026-12-11'],
      { from: '2026-11-13', to: '2026-12-11' },
    ],
    [
      'a read from months back',
      ['2026-06-01', '2026-12-11'],
      { from: '2026-11-13', to: '2026-12-11' },
    ],
    [
      'a recent read',
      ['2026-12-01', '2026-12-11'],
      { from: '2026-12-03', to: '2026-12-11' },
    ],
    [
      'a read past today',
      ['2026-12-01', '2099-01-01'],
      { from: '2026-12-03', to: '2026-12-11' },
    ],
    ['an old read', ['2026-01-01', '2026-01-31'], null],
  ])('for %s', (_, [from, to], want) => {
    expect(removalRange({ from, to }, now)).toEqual(want);
  });
});

describe('backfillRead', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const covering = (from: string) => ({ from, to: '2026-12-11', readAt });
  it.each([
    [
      'nothing read yet: the latest half year',
      null,
      { from: '2026-06-15', to: '2026-12-11' },
    ],
    [
      'the day before the covered span',
      covering('2026-11-11'),
      { from: '2026-05-15', to: '2026-11-10' },
    ],
    [
      'no further back than two years',
      covering('2025-02-01'),
      { from: '2024-12-11', to: '2025-01-31' },
    ],
    ['nothing once two years are covered', covering('2024-12-11'), null],
    ['nothing past two years', covering('2024-01-01'), null],
  ])('%s', (_, stored, want) => {
    expect(backfillRead(stored, now)).toEqual(want);
  });
});

describe('historyTarget', () => {
  it('is two years before today', () => {
    expect(historyTarget(new Date('2026-12-11T23:59:00Z'))).toBe('2024-12-11');
  });
});
