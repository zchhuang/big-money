import { createHash } from 'node:crypto';

import { beforeEach, describe, expect, it } from 'vitest';

import { createCategorizationReview, fingerprint } from './review';
import { sha256Hex } from './sha256';
import { emptyReviewState, validateReviewState } from './state';
import type {
  ReviewLedger,
  ReviewPersistence,
  ReviewTransaction,
} from './types';

const categories = [
  { id: 'food', name: 'Groceries', income: false },
  { id: 'travel', name: 'Travel', income: false },
  { id: 'salary', name: 'Salary', income: true },
];

function transaction(
  id: string,
  overrides: Partial<ReviewTransaction> = {},
): ReviewTransaction {
  return {
    id,
    account: 'bank',
    payee: 'shop',
    merchant: 'Test market',
    amount: -1250,
    date: '2026-11-12',
    category: null,
    eligible: true,
    ...overrides,
  };
}

let transactions: ReviewTransaction[];
let events: string[];
let ledger: ReviewLedger;
let persistence: ReviewPersistence;

beforeEach(() => {
  transactions = ['one', 'two', 'three', 'four'].map(id => transaction(id));
  events = [];
  ledger = {
    transactions: async () => structuredClone(transactions),
    categories: async () => categories,
    setCategory: async (id, category) => {
      const tx = transactions.find(t => t.id === id);
      if (!tx) throw new Error('missing');
      tx.category = category;
      events.push(`write ${id}=${category}`);
    },
  };
  const state = emptyReviewState('scope');
  persistence = {
    state,
    // An asynchronous store, like the app's budget folder.
    save: async () => {
      await Promise.resolve();
      validateReviewState(state, 'scope');
      events.push(
        `save ${state.decisions.map(d => d.status).join(',') || 'none'}`,
      );
    },
  };
});

function review() {
  return createCategorizationReview(ledger, persistence, undefined, () => 0);
}

describe('sha256Hex', () => {
  it('matches node:crypto, so fingerprints saved by the CLI stay valid', () => {
    for (const text of [
      '',
      'abc',
      'a'.repeat(55),
      'a'.repeat(56),
      'a'.repeat(64),
      'Café ☕ 🧾',
      JSON.stringify(['id', 'acct', null, 'M', -1250, '2026-11-12', null]),
    ]) {
      expect(sha256Hex(text)).toBe(
        createHash('sha256').update(text).digest('hex'),
      );
    }
  });

  it('fingerprints the fields the CLI always has', () => {
    const tx = transaction('one');
    expect(fingerprint(tx)).toBe(
      createHash('sha256')
        .update(
          JSON.stringify([
            tx.id,
            tx.account,
            tx.payee,
            tx.merchant,
            tx.amount,
            tx.date,
            tx.importedId,
          ]),
        )
        .digest('hex'),
    );
  });
});

describe('createCategorizationReview', () => {
  it('saves the journal before writing to the ledger with an asynchronous store', async () => {
    await review().approve('one', 'food');
    expect(events).toEqual([
      'save none',
      'save applying',
      'write one=food',
      'save applied',
    ]);
  });

  it('lets an explicit choice win over a saved suggestion', async () => {
    await review().approve('one', 'food');
    await review().approve('two', 'food');
    await review().suggest();
    const suggested = (await review().queue()).find(t => t.id === 'three');
    expect(suggested?.suggestion?.category).toBe('food');

    const decision = await review().approve('three', 'travel');
    expect(transactions[2].category).toBe('travel');
    // The suggestion is not credited for a category the person chose.
    expect(decision.suggestion).toBeUndefined();
  });

  it('credits a suggestion only when it is accepted, not when picked', async () => {
    await review().approve('one', 'food');
    await review().approve('two', 'food');
    await review().suggest();
    // An explicit pick that agrees with the suggestion is still the person's.
    expect(
      (await review().approve('three', 'food')).suggestion,
    ).toBeUndefined();
    await review().suggest();
    expect((await review().approve('four')).suggestion?.category).toBe('food');
  });

  it('never replaces a category set outside the review', async () => {
    transactions[0].category = 'travel';
    await expect(review().approve('one', 'food')).rejects.toThrow(
      'already categorized',
    );
    expect(transactions[0].category).toBe('travel');
  });

  it('undoes a whole batch, newest first, and reports the latest batch', async () => {
    const engine = review();
    await engine.approve('one', 'food', { batch: 'bulk' });
    await engine.approve('two', 'food', { batch: 'bulk' });
    await engine.approve('three', 'travel');

    const latest = engine.latestBatch();
    expect(latest?.decisions.map(d => d.transactionId)).toEqual(['three']);
    await engine.undoBatch(latest?.batch ?? '');

    expect(engine.latestBatch()?.batch).toBe('bulk');
    events = [];
    const undone = await engine.undoBatch('bulk');
    expect(undone.map(d => d.transactionId)).toEqual(['two', 'one']);
    expect(transactions.map(t => t.category)).toEqual([null, null, null, null]);
    expect(engine.latestBatch()).toBeNull();
  });

  it('undoes none of a batch when one transaction changed since', async () => {
    const engine = review();
    await engine.approve('one', 'food', { batch: 'bulk' });
    await engine.approve('two', 'food', { batch: 'bulk' });
    transactions[0].category = 'travel';
    expect(await engine.canUndoBatch('bulk')).toBe(false);
    await expect(engine.undoBatch('bulk')).rejects.toThrow('changed since');
    // All or nothing: the untouched one keeps its category too.
    expect(transactions.slice(0, 2).map(t => t.category)).toEqual([
      'travel',
      'food',
    ]);
  });

  it('saves suggestions once per pass, not once per queued transaction', async () => {
    const engine = review();
    await engine.approve('one', 'food');
    await engine.approve('two', 'food');
    transactions.push(
      ...Array.from({ length: 20 }, (_, i) => transaction(`more-${i}`)),
    );
    events = [];
    const results = await engine.suggest({ limit: 100 });
    expect(results.filter(r => r.state === 'suggested')).toHaveLength(22);
    expect(events.filter(e => e.startsWith('save'))).toHaveLength(1);
    // Nothing changed: nothing to save.
    events = [];
    await engine.suggest({ limit: 100 });
    expect(events).toEqual([]);
  });

  it('keeps batch and split parent in saved decisions', async () => {
    const decision = await review().approve('one', 'food', {
      batch: 'b',
      splitParent: 'parent',
    });
    expect(decision).toMatchObject({ batch: 'b', splitParent: 'parent' });
    expect(() =>
      validateReviewState(
        {
          ...persistence.state,
          decisions: [{ ...decision, batch: 3 }],
        },
        'scope',
      ),
    ).toThrow('Invalid categorization decision');
  });
});
