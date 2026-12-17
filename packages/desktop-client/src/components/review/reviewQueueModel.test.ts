import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import { describeReviewOutcome } from './reviewMessages';
import {
  actionTargets,
  focusAfterRemoval,
  moveFocus,
  planSplit,
  signedAmount,
  whyLeft,
} from './reviewQueueModel';

function item(id: string): ReviewQueueItem {
  return {
    id,
    account: 'checking',
    payee: null,
    merchant: id,
    amount: -100,
    date: '2026-11-12',
    category: null,
    eligible: true,
    notes: null,
    parentId: null,
    transactionId: id,
    fingerprint: id,
    state: 'pending',
    attempts: 0,
  };
}
const items = ['a', 'b', 'c', 'd'].map(item);
const parse = (text: string) =>
  /^\d+(\.\d\d)?$/.test(text) ? Math.round(Number(text) * 100) : null;

describe('signedAmount', () => {
  it('signs every amount with a real minus', () => {
    const format = (value: number) => (value / 100).toFixed(2);
    expect(signedAmount(-1250, format)).toBe('−12.50');
    expect(signedAmount(1250, format)).toBe('+12.50');
    expect(signedAmount(0, format)).toBe('0.00');
  });
});

describe('actionTargets', () => {
  it('acts on the selection when the focused row is in it', () => {
    const targets = actionTargets(items, 'b', new Set(['b', 'd']));
    expect(targets.map(t => t.id)).toEqual(['b', 'd']);
  });

  it('acts on the focused row alone when it is outside the selection', () => {
    expect(actionTargets(items, 'a', new Set(['b'])).map(t => t.id)).toEqual([
      'a',
    ]);
  });

  it('acts on the selection with no focus, and on nothing with neither', () => {
    expect(actionTargets(items, null, new Set(['c'])).map(t => t.id)).toEqual([
      'c',
    ]);
    expect(actionTargets(items, null, new Set())).toEqual([]);
  });
});

describe('focus movement', () => {
  it('moves within the list and stops at its ends', () => {
    expect(moveFocus(items, null, 1)).toBe('a');
    expect(moveFocus(items, null, -1)).toBe('d');
    expect(moveFocus(items, 'a', -1)).toBe('a');
    expect(moveFocus(items, 'c', 1)).toBe('d');
    expect(moveFocus([], 'a', 1)).toBeNull();
  });

  it('lands on the next remaining row after rows are categorized', () => {
    expect(focusAfterRemoval(items, [items[0], items[3]], 'b')).toBe('d');
    expect(focusAfterRemoval(items, [items[0]], 'd')).toBe('a');
    expect(focusAfterRemoval(items, items, 'c')).toBe('c');
    expect(focusAfterRemoval(items, [], 'c')).toBeNull();
    // Nothing was focused: loading the queue does not pick a row.
    expect(focusAfterRemoval([], items, null)).toBeNull();
  });
});

describe('planSplit', () => {
  it('fills the one blank line with the remainder, in the spending direction', () => {
    const plan = planSplit(
      -1250,
      [
        { amount: '10.00', category: 'food' },
        { amount: '', category: 'travel' },
      ],
      parse,
    );
    expect(plan).toEqual({
      amounts: [-1000, -250],
      remaining: 0,
      fillIndex: 1,
      isValid: true,
    });
  });

  it.each([
    [
      'parts that do not add up',
      [
        { amount: '10.00', category: 'food' },
        { amount: '1.00', category: 'travel' },
      ],
    ],
    [
      'a part with no category',
      [
        { amount: '10.00', category: 'food' },
        { amount: '', category: null },
      ],
    ],
    [
      'a part larger than the whole',
      [
        { amount: '13.00', category: 'food' },
        { amount: '', category: 'travel' },
      ],
    ],
    [
      'an unreadable amount',
      [
        { amount: 'ten', category: 'food' },
        { amount: '', category: 'travel' },
      ],
    ],
    ['a single part', [{ amount: '', category: 'food' }]],
  ])('refuses %s', (_case, lines) => {
    expect(planSplit(-1250, lines, parse).isValid).toBe(false);
  });

  it('keeps income positive', () => {
    const plan = planSplit(
      500,
      [
        { amount: '3.00', category: 'salary' },
        { amount: '2.00', category: 'gifts' },
      ],
      parse,
    );
    expect(plan.amounts).toEqual([300, 200]);
    expect(plan.isValid).toBe(true);
  });
});

describe('what Categorize leaves', () => {
  const bank = { ...item('x'), importedId: 'big-money:x' };
  const t = ((text: string, values?: { count?: number }) =>
    text.replace('{{count}}', String(values?.count))) as TFunction;

  it('counts each reason on its own, and no reason that has none', () => {
    const left = [
      { ...bank, state: 'abstained' as const, newCategory: 'groceries' },
      { ...bank, state: 'abstained' as const },
      { ...bank, state: 'abstained' as const },
      { ...bank, state: 'pending' as const },
      { ...bank, importedId: 'big-money:x:opening' },
    ].map(whyLeft);

    expect(
      describeReviewOutcome(t, {
        kind: 'auto',
        count: 0,
        left,
        isAiStopped: false,
      }),
    ).toBe(
      '5 still need a category. None of your categories fits, so add one in Review: 1. AI was not sure: 2. AI was not asked, as Settings or the bank record rules it out: 1. Not from a linked bank, so AI does not see them: 1.',
    );
  });

  it('gives no reasons when the AI stopped, as another line says why', () => {
    expect(
      describeReviewOutcome(t, {
        kind: 'auto',
        count: 2,
        left: ['not-asked'],
        isAiStopped: true,
      }),
    ).toBe('Categorized 2 transactions. 1 still needs a category.');
  });
});
