import { describe, expect, it } from 'vitest';

import { categoryToSave } from './mapping';
import type { Decision } from './types';

const tx = (id: string, category = 'food') => ({ id, category });

function decision(
  transactionId: string,
  fields: Partial<Decision> = {},
): Decision {
  return {
    id: `d-${transactionId}`,
    transactionId,
    account: 'checking',
    payee: 'market',
    direction: 'expense',
    previous: null,
    category: 'food',
    fingerprint: 'f',
    status: 'applied',
    createdAt: '2026-12-16T00:00:00.000Z',
    ...fields,
  };
}

const byAi = (category = 'food') =>
  ({ category, explanation: 'Suggested.', source: 'ai' }) as const;

describe('categoryToSave', () => {
  it('needs two choices of the person that agree', () => {
    expect(categoryToSave([decision('a')], [tx('a'), tx('b')])).toBeNull();
    expect(
      categoryToSave([decision('a'), decision('b')], [tx('a'), tx('b')]),
    ).toBe('food');
  });

  it('counts a suggestion that was seen, and not one applied unseen', () => {
    const latest = [tx('a'), tx('b')];
    const own = decision('a');
    expect(
      categoryToSave([own, decision('b', { suggestion: byAi() })], latest),
    ).toBeNull();
    expect(
      categoryToSave(
        [own, decision('b', { suggestion: byAi(), seen: true })],
        latest,
      ),
    ).toBe('food');
  });

  it('is not put off by what an AI applied unseen', () => {
    expect(
      categoryToSave(
        [
          decision('a'),
          decision('b'),
          decision('c', { category: 'travel', suggestion: byAi('travel') }),
        ],
        [tx('c', 'travel'), tx('a'), tx('b')],
      ),
    ).toBe('food');
  });

  it('saves nothing while the latest five differ, and forgets older ones', () => {
    const decisions = ['a', 'b', 'c', 'd', 'e'].map(id => decision(id));
    const same = decisions.map(d => tx(d.transactionId));
    expect(
      categoryToSave(decisions, [...same.slice(0, 4), tx('old', 'travel')]),
    ).toBeNull();
    expect(categoryToSave(decisions, [...same, tx('old', 'travel')])).toBe(
      'food',
    );
  });

  it('does not count a choice that was undone, changed or part of a split', () => {
    const latest = [tx('a'), tx('b')];
    for (const other of [
      decision('b', { status: 'undone' }),
      decision('b', { category: 'travel' }),
      decision('b', { splitParent: 'p' }),
    ]) {
      expect(categoryToSave([decision('a'), other], latest)).toBeNull();
    }
  });
});
