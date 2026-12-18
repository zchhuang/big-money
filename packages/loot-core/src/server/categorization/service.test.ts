import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { runMutator } from '#server/mutators';
import {
  deleteRule,
  getRules,
  insertRule,
  loadRules,
} from '#server/transactions/transaction-rules';
import { clearUndo, redo, undo, withUndo } from '#server/undo';
import { TO_REVIEW_FILTER } from '#shared/categorization/to-review';
import { q } from '#shared/query';
import type {
  AiAppReport,
  AiCategories,
  AiSettings,
  RuleConditionEntity,
} from '#types/models';

import { app } from './app';
import {
  confirmAutomatic,
  listAutomatic,
  recordRun,
  undoAutomatic,
} from './automatic';
import { createReviewService } from './service';
import { addNamedStandardCategory, addStandardCategory } from './standard-set';
import { reviewScope, reviewStatePath } from './storage';

let budgetDir: string;
let scope: string;

beforeEach(async () => {
  await global.emptyDatabase()();
  budgetDir = mkdtempSync(join(tmpdir(), 'big-money-review-'));
  scope = reviewScope('budget-one', 'person-a');

  await db.insertAccount({ id: 'checking', name: 'Checking' });
  await db.insertAccount({ id: 'savings', name: 'Savings' });
  await db.insertAccount({ id: 'brokerage', name: 'Brokerage', offbudget: 1 });
  const group = await db.insertCategoryGroup({ id: 'g', name: 'Spending' });
  await db.insertCategory({ id: 'food', name: 'Groceries', cat_group: group });
  await db.insertCategory({ id: 'travel', name: 'Travel', cat_group: group });
  await db.insertPayee({ id: 'market', name: 'Corner market' });

  const tx = (id: string, fields: Record<string, unknown> = {}) =>
    db.insertTransaction({
      id,
      account: 'checking',
      payee: 'market',
      amount: -1250,
      date: '2026-11-12',
      ...fields,
    });
  await tx('t1');
  await tx('t2', { date: '2026-11-13' });
  await tx('t3', { date: '2026-11-14' });
  await tx('done', { category: 'travel' });
  await tx('zero', { amount: 0 });
  await tx('offbudget', { account: 'brokerage' });
  await tx('opening', { starting_balance_flag: 1 });

  // Left out of the queue: a closed account, both sides of a transfer, and
  // an uncategorized split parent whose part is categorized.
  await db.insertAccount({ id: 'old', name: 'Old card', closed: 1 });
  await tx('closed', { account: 'old' });
  await db.insertPayee({
    id: 'to-savings',
    name: '',
    transfer_acct: 'savings',
  });
  await tx('transfer-out', {
    payee: 'to-savings',
    transfer_id: 'transfer-in',
  });
  await tx('transfer-in', {
    account: 'savings',
    amount: 1250,
    transfer_id: 'transfer-out',
  });
  await tx('parent', { is_parent: 1, amount: -3000 });
  await tx('child', {
    is_child: 1,
    parent_id: 'parent',
    amount: -3000,
    category: 'food',
  });
});

afterEach(() => rmSync(budgetDir, { recursive: true, force: true }));

function service(person = scope) {
  return createReviewService({
    location: async () => ({ budgetDir, scope: person }),
  });
}

async function categoryOf(id: string) {
  return (await db.getTransaction(id))?.category ?? null;
}

describe('review service', () => {
  it('lists only uncategorized, reviewable transactions in open on-budget accounts', async () => {
    const { items, undo } = await service().queue();
    expect(items.map(item => item.id).sort()).toEqual(['t1', 't2', 't3']);
    expect(items.find(item => item.id === 't1')).toMatchObject({
      merchant: 'Corner market',
      state: 'pending',
      parentId: null,
    });
    expect(undo).toBeNull();
  });

  it('is the list the query filter for it gives', async () => {
    await db.insertTransaction({
      id: 'loose-part',
      is_child: 1,
      parent_id: 'parent',
      account: 'checking',
      amount: -500,
      date: '2026-11-12',
    });
    // A transfer whose other side is gone, and no payee at all.
    await db.insertTransaction({
      id: 'half-transfer',
      account: 'checking',
      payee: 'to-savings',
      amount: -700,
      date: '2026-11-12',
    });
    await db.insertTransaction({
      id: 'no-payee',
      account: 'checking',
      amount: -700,
      date: '2026-11-12',
    });

    const { items } = await service().queue();
    const { data } = await aqlQuery(
      q('transactions')
        .options({ splits: 'inline' })
        .filter(TO_REVIEW_FILTER)
        .select('id'),
    );
    const ids = (data as { id: string }[]).map(({ id }) => id).sort();
    expect(ids).toEqual(items.map(({ id }) => id).sort());
    expect(ids).toEqual(['loose-part', 'no-payee', 't1', 't2', 't3']);
  });

  it('categorizes in one batch, learns from it and undoes the batch', async () => {
    const result = await service().approve([
      { id: 't1', category: 'food' },
      { id: 't2', category: 'food' },
      { id: 'done', category: 'food' },
    ]);
    expect(result.applied).toEqual(['t1', 't2']);
    // An existing category is an explicit choice and is never replaced.
    expect(result.failed).toEqual([
      { id: 'done', error: 'already-categorized' },
    ]);
    expect(await categoryOf('done')).toBe('travel');
    expect(await categoryOf('t1')).toBe('food');

    // Two consistent corrections for this payee and account suggest t3.
    const queue = await service().queue();
    expect(queue.items.map(item => item.id)).toEqual(['t3']);
    expect(queue.items[0]).toMatchObject({
      state: 'suggested',
      suggestion: { category: 'food', source: 'correction' },
    });
    expect(queue.undo).toEqual({
      batch: result.batch,
      count: 2,
      split: false,
    });

    expect(await service().undo(result.batch)).toEqual({ undone: 2 });
    expect(await categoryOf('t1')).toBeNull();
    expect(await categoryOf('t2')).toBeNull();
    const after = await service().queue();
    expect(after.undo).toBeNull();
    // Without the corrections there is nothing to suggest any more.
    expect(after.items.find(item => item.id === 't3')?.suggestion).toBe(
      undefined,
    );
  });

  it('accepts a suggestion, and lets a dismissed one stay dismissed', async () => {
    await service().approve([
      { id: 't1', category: 'food' },
      { id: 't2', category: 'food' },
    ]);
    await service().queue();
    expect(await service().reject([{ id: 't3', shown: 'food' }])).toEqual({
      failed: [],
    });
    const rejected = await service().queue();
    expect(rejected.items[0]).toMatchObject({ id: 't3', state: 'rejected' });
    expect(
      await service().approve([{ id: 't3', shown: 'food' }]),
    ).toMatchObject({
      applied: [],
      failed: [{ id: 't3', error: 'no-suggestion' }],
    });
  });

  describe('saving a category for a payee', () => {
    // The shared setup has one transaction of the payee under Travel.
    beforeEach(async () => {
      await loadMappings();
      await loadRules();
      await db.updateTransaction({ id: 'done', category: null });
    });
    const categoryRules = () =>
      getRules().map(rule => {
        const { conditions, actions } = rule.serialize();
        return [conditions[0].value, actions[0].value];
      });

    it('makes a rule after two choices that agree, and undoes it with them', async () => {
      const first = await service().approve([{ id: 't1', category: 'food' }]);
      expect(first.saved).toEqual([]);
      expect(getRules()).toEqual([]);

      const second = await service().approve([{ id: 't2', category: 'food' }]);
      expect(second.saved).toEqual([
        { payee: 'Corner market', category: 'Groceries' },
      ]);
      expect(categoryRules()).toEqual([['market', 'food']]);

      // Nothing more to save.
      const third = await service().approve([{ id: 't3', category: 'food' }]);
      expect(third.saved).toEqual([]);
      expect(getRules()).toHaveLength(1);

      await service().undo(third.batch);
      expect(getRules()).toHaveLength(1);
      await service().undo(second.batch);
      expect(getRules()).toEqual([]);
    });

    it('saves nothing for a payee with mixed categories', async () => {
      await db.updateTransaction({ id: 'done', category: 'travel' });
      const result = await service().approve([
        { id: 't1', category: 'food' },
        { id: 't2', category: 'food' },
      ]);
      expect(result.applied).toHaveLength(2);
      expect(result.saved).toEqual([]);
      expect(getRules()).toEqual([]);
    });

    it('follows both learning switches', async () => {
      const both = [
        { id: 't1', category: 'food' },
        { id: 't2', category: 'food' },
      ];
      await db.insert('preferences', {
        id: 'learn-categories',
        value: 'false',
      });
      const off = await service().approve(both);
      expect(off.saved).toEqual([]);
      await service().undo(off.batch);

      await db.update('preferences', { id: 'learn-categories', value: 'true' });
      await db.updatePayee({ id: 'market', learn_categories: 0 });
      expect((await service().approve(both)).saved).toEqual([]);
      expect(getRules()).toEqual([]);
    });

    it('gives a rule its old category back on undo, unless it was edited', async () => {
      const id = await insertRule({
        stage: null,
        conditionsOp: 'and',
        conditions: [{ op: 'is', field: 'payee', value: 'market' }],
        actions: [{ op: 'set', field: 'category', value: 'travel' }],
      });
      const both = [
        { id: 't1', category: 'food' },
        { id: 't2', category: 'food' },
      ];
      const first = await service().approve(both);
      expect(categoryRules()).toEqual([['market', 'food']]);
      await service().undo(first.batch);
      expect(categoryRules()).toEqual([['market', 'travel']]);

      const second = await service().approve(both);
      await deleteRule(id);
      expect(await service().undo(second.batch)).toEqual({ undone: 2 });
      expect(getRules()).toEqual([]);
    });
  });

  it('keeps feedback per person', async () => {
    await service().approve([
      { id: 't1', category: 'food' },
      { id: 't2', category: 'food' },
    ]);
    const other = service(reviewScope('budget-one', 'person-b'));
    const queue = await other.queue();
    expect(queue.items.map(item => item.id)).toEqual(['t3']);
    expect(queue.items[0].suggestion).toBeUndefined();
    expect(queue.undo).toBeNull();
  });

  it('refuses unreadable feedback instead of starting over', async () => {
    await service().queue();
    writeFileSync(reviewStatePath(budgetDir, scope), '{"version":2}');
    await expect(service().queue()).rejects.toThrow(
      'Invalid categorization state',
    );
    expect(readFileSync(reviewStatePath(budgetDir, scope), 'utf8')).toBe(
      '{"version":2}',
    );
  });

  it('refuses to undo a batch when someone changed part of it since', async () => {
    const { batch } = await service().approve([
      { id: 't1', category: 'food' },
      { id: 't2', category: 'food' },
    ]);
    await db.updateTransaction({ id: 't1', category: 'travel' });
    // Not offered, and refused as a whole when asked.
    expect((await service().queue()).undo).toBeNull();
    expect(await service().undo(batch)).toEqual({
      undone: 0,
      error: 'changed',
    });
    expect(await categoryOf('t1')).toBe('travel');
    expect(await categoryOf('t2')).toBe('food');
  });

  it('splits into categorized parts and joins them back on undo', async () => {
    expect(
      await service().split('t1', [
        { amount: -1000, category: 'food' },
        { amount: -200, category: 'travel' },
      ]),
    ).toEqual({ error: 'invalid-split' });
    // Parts that add up but mix signs are refused too.
    expect(
      await service().split('t1', [
        { amount: -1500, category: 'food' },
        { amount: 250, category: 'travel' },
      ]),
    ).toEqual({ error: 'invalid-split' });

    const result = await service().split('t1', [
      { amount: -1000, category: 'food' },
      { amount: -250, category: 'travel' },
    ]);
    if ('error' in result) throw new Error(result.error);
    expect(result.failed).toEqual([]);
    const children = await db.all<{ id: string; category: string }>(
      `SELECT id, category FROM v_transactions_internal_alive
        WHERE parent_id = 't1' ORDER BY amount`,
    );
    expect(children.map(c => c.category)).toEqual(['food', 'travel']);
    const queue = await service().queue();
    expect(queue.items.map(item => item.id).sort()).toEqual(['t2', 't3']);
    expect(queue.undo).toMatchObject({ count: 2, split: true });

    expect(await service().undo(result.batch)).toEqual({ undone: 2 });
    const parent = await db.getTransaction('t1');
    expect(parent).toMatchObject({ is_parent: false, category: null });
    expect(
      await db.all(
        `SELECT id FROM v_transactions_internal_alive WHERE parent_id = 't1'`,
      ),
    ).toEqual([]);
    expect((await service().queue()).items.map(item => item.id).sort()).toEqual(
      ['t1', 't2', 't3'],
    );
  });
});

describe('asking the AI', () => {
  type Answer = AiCategories['answers'][string];
  type Asked = {
    transactions: string[];
    categories: string[];
    addable: string[];
  };
  const isCalled = (value: string): Answer => ({ kind: 'answer', value });

  let asked: Asked[];
  let reports: AiAppReport[];
  let settings: { data: AiSettings } | { error: string };
  /** The server's answer about a bank transaction. */
  let answerAbout: (bankId: string) => Answer | undefined;
  let stopped: AiCategories['stopped'];
  /** Runs while the question is on its way. */
  let meanwhile: () => Promise<unknown>;

  beforeEach(async () => {
    asked = [];
    reports = [];
    settings = {
      data: {
        enabled: true,
        provider: 'gemini',
        geminiTier: 'paid',
        geminiModel: 'fixture-model',
        localAddress: null,
        localModel: null,
        dailyCap: 100,
        freeMerchantConsent: false,
        sendAllNames: false,
        hasGeminiKey: true,
        canUseLocal: false,
        usage: { today: 0, month: 0 },
      },
    };
    answerAbout = () => isCalled('Groceries');
    stopped = null;
    meanwhile = async () => undefined;
    await loadMappings();
    await loadRules();
    for (const id of ['t1', 't2', 't3']) await fromBank(id);
  });

  async function fromBank(id: string) {
    await db.updateTransaction({ id, imported_id: `big-money:bank-${id}` });
  }

  function aiService(person = () => scope) {
    return createReviewService({
      location: async () => ({ budgetDir, scope: person() }),
      ai: {
        settings: async () => settings,
        report: report => void reports.push(report),
        async categories(request) {
          asked.push(request);
          await meanwhile();
          const answers: AiCategories['answers'] = {};
          for (const id of request.transactions) {
            const answer = answerAbout(id);
            if (answer) answers[id] = answer;
          }
          return {
            data: {
              answers,
              stopped,
              provenance: {
                model: 'fixture-model',
                task: 'categorize',
                version: 1,
              },
              round: '0a1b2c3d',
            },
          };
        },
      },
    });
  }

  async function itemsById(review = aiService()) {
    const { items } = await review.queue();
    return new Map(items.map(item => [item.id, item]));
  }

  it('saves what was seen and accepted, never what was applied unseen, and then asks no more', async () => {
    await db.updateTransaction({ id: 'done', category: 'food' });
    const review = aiService();
    await review.askAi();
    const both = [
      { id: 't1', shown: 'food' },
      { id: 't2', shown: 'food' },
    ];
    const unseen = await review.approve(both);
    expect(unseen.applied).toEqual(['t1', 't2']);
    expect(unseen.saved).toEqual([]);
    expect(getRules()).toEqual([]);

    for (const id of ['t1', 't2']) {
      await db.insertTransaction({
        id: `${id}-next`,
        account: 'checking',
        payee: 'market',
        amount: -900,
        date: '2026-11-20',
      });
      await fromBank(`${id}-next`);
    }
    // Two applied before are suggested for the next, as corrections.
    await review.queue();
    const seen = await review.approve(
      both.map(item => ({ ...item, id: `${item.id}-next` })),
      { seen: true },
    );
    expect(seen.saved).toEqual([
      { payee: 'Corner market', category: 'Groceries' },
    ]);

    // The rule speaks for another account too, where no correction does.
    asked = [];
    await db.insertTransaction({
      id: 'other-card',
      account: 'savings',
      payee: 'market',
      amount: -700,
      date: '2026-11-21',
    });
    await fromBank('other-card');
    await review.askAi(['other-card']);
    expect(asked).toEqual([]);
    expect((await itemsById(review)).get('other-card')).toMatchObject({
      suggestion: { category: 'food', source: 'rule' },
    });
  });

  it('suggests, with where it came from, and changes no transaction', async () => {
    // Not from a bank, so there is no record to ask by.
    await db.updateTransaction({ id: 't3', imported_id: 'file-row-3' });
    const review = aiService();
    expect(await review.askAi()).toEqual({
      changed: 2,
      hasMore: false,
      stopped: null,
    });
    expect(asked).toEqual([
      {
        transactions: expect.arrayContaining(['bank-t1', 'bank-t2']),
        categories: expect.arrayContaining(['Groceries', 'Travel']),
        addable: expect.arrayContaining(['Eating Out', 'Health']),
      },
    ]);
    expect(asked[0].addable).not.toContain('Groceries');
    expect(asked[0].addable).not.toContain('Travel');
    expect(asked[0].transactions).toHaveLength(2);

    const items = await itemsById(review);
    expect(items.get('t1')).toMatchObject({
      state: 'suggested',
      suggestion: {
        category: 'food',
        source: 'ai',
        model: 'fixture-model',
        promptVersion: 'categorize-v1',
      },
    });
    expect(items.get('t3')?.suggestion).toBeUndefined();
    for (const id of ['t1', 't2', 't3']) {
      expect(await categoryOf(id)).toBeNull();
    }

    // Accepting is what applies it, credited to the AI.
    expect(
      (await review.approve([{ id: 't1', shown: 'food' }])).applied,
    ).toEqual(['t1']);
    expect(await categoryOf('t1')).toBe('food');
    expect(await categoryOf('t2')).toBeNull();
    const saved = JSON.parse(
      readFileSync(reviewStatePath(budgetDir, scope), 'utf8'),
    );
    expect(saved.decisions[0].suggestion.source).toBe('ai');
  });

  it('offers a missing standard category until it is added or declined, and never applies one', async () => {
    answerAbout = id => isCalled(id === 'bank-t1' ? 'Health' : 'Eating Out');
    const review = aiService();
    expect((await review.askAi()).changed).toBe(3);
    let items = await itemsById(review);
    expect(items.get('t1')).toMatchObject({
      state: 'abstained',
      newCategory: 'health',
    });
    expect(items.get('t1')?.suggestion).toBeUndefined();
    // What is applied unseen takes suggestions only.
    expect(await review.applySuggestions(['t1', 't2'])).toEqual({
      count: 0,
      left: 2,
    });
    expect(await categoryOf('t1')).toBeNull();

    await review.declineCategory('health');
    items = await itemsById(review);
    expect(items.get('t1')?.newCategory).toBeUndefined();
    expect(items.get('t2')?.newCategory).toBe('eating-out');
    await review.askAi();
    expect(asked.at(-1)?.addable).not.toContain('Health');
    // An answer that was not offered is none.
    expect((await itemsById(review)).get('t1')).toMatchObject({
      state: 'retry',
    });

    const added = await runMutator(() => addStandardCategory('eating-out'));
    const category = 'id' in added ? added.id : '';
    expect(
      await db.first('SELECT name FROM categories WHERE id = ?', [category]),
    ).toEqual({ name: 'Eating Out' });
    expect((await itemsById(review)).get('t2')?.newCategory).toBeUndefined();
    await review.approve([{ id: 't2', category }]);
    expect(await categoryOf('t2')).toBe(category);
  });

  it('keeps the other categories to add when one is added', async () => {
    answerAbout = id => isCalled(id === 'bank-t1' ? 'Health' : 'Eating Out');
    const review = aiService();
    await review.askAi();
    const added = await runMutator(() => addStandardCategory('health'));
    const category = 'id' in added ? added.id : '';
    await review.approve([{ id: 't1', category }]);

    // Not even asked about again, so an AI that stopped takes nothing away.
    asked = [];
    await review.askAi();
    expect(asked).toEqual([]);
    expect((await itemsById(review)).get('t2')).toMatchObject({
      state: 'abstained',
      newCategory: 'eating-out',
    });

    // Gone once the budget has it, whoever added it.
    await runMutator(() => addStandardCategory('eating-out'));
    await review.askAi();
    expect(asked).toHaveLength(1);
    expect((await itemsById(review)).get('t2')?.newCategory).toBeUndefined();
  });

  it('adds a category under the name it was given, or uses the one that has it', async () => {
    const named = (key: string, name: string) =>
      runMutator(() => addNamedStandardCategory(key, name));
    const nameOf = async (id: string) =>
      db.first('SELECT name, hidden FROM categories WHERE id = ?', [id]);

    const added = await named('eating-out', '  Going   out ');
    expect(added).toEqual({ id: expect.any(String) });
    const id = 'id' in added ? added.id : '';
    expect(await nameOf(id)).toEqual({ name: 'Going out', hidden: 0 });

    await runMutator(() => db.update('categories', { id, hidden: 1 }));
    expect(await named('health', 'going out')).toEqual({
      id,
      isExisting: true,
    });
    expect(await nameOf(id)).toEqual({ name: 'Going out', hidden: 0 });
  });

  it('takes back what it would add when AI is turned off', async () => {
    answerAbout = () => isCalled('Health');
    const review = aiService();
    await review.askAi();
    if ('data' in settings) settings.data.enabled = false;
    expect((await review.askAi()).changed).toBe(3);
    const item = (await itemsById(review)).get('t1');
    expect(item?.state).toBe('pending');
    expect(item?.newCategory).toBeUndefined();
  });

  it("asks about nothing the owner's corrections or rules decide", async () => {
    const review = aiService();
    await review.approve([
      { id: 't1', category: 'travel' },
      { id: 't2', category: 'travel' },
    ]);
    // t3 has the same payee, so the corrections speak for it.
    await db.insertPayee({ id: 'ruled', name: 'Ruled shop' });
    await db.insertTransaction({
      id: 'by-rule',
      account: 'checking',
      payee: 'ruled',
      amount: -500,
      date: '2026-11-14',
      imported_id: 'big-money:bank-by-rule',
    });
    await insertRule({
      stage: null,
      conditionsOp: 'and',
      conditions: [{ op: 'is', field: 'payee', value: 'ruled' }],
      actions: [{ op: 'set', field: 'category', value: 'travel' }],
    });
    expect(await review.askAi()).toMatchObject({ changed: 1, stopped: null });
    expect(asked).toEqual([]);
    const items = await itemsById(review);
    expect(items.get('t3')?.suggestion).toMatchObject({
      category: 'travel',
      source: 'correction',
    });
    expect(items.get('by-rule')?.suggestion).toMatchObject({
      category: 'travel',
      source: 'rule',
    });
    // Offered, not applied, until it is accepted.
    expect(await categoryOf('by-rule')).toBeNull();
    await review.approve([{ id: 'by-rule', shown: 'travel' }]);
    expect(await categoryOf('by-rule')).toBe('travel');
  });

  it('gives way to corrections and rules made after it answered', async () => {
    await db.insertPayee({ id: 'ruled', name: 'Ruled shop' });
    await db.updateTransaction({ id: 't3', payee: 'ruled' });
    await db.insertTransaction({
      id: 't4',
      account: 'checking',
      payee: 'market',
      amount: -700,
      date: '2026-11-15',
      imported_id: 'big-money:bank-t4',
    });
    const review = aiService();
    expect((await review.askAi()).changed).toBe(4);

    // Two explicit choices for the payee now outweigh the AI's word on t4.
    await review.approve([
      { id: 't1', category: 'travel' },
      { id: 't2', category: 'travel' },
    ]);
    expect((await itemsById(review)).get('t4')?.suggestion).toMatchObject({
      category: 'travel',
      source: 'correction',
    });

    const rule = await insertRule({
      stage: null,
      conditionsOp: 'and',
      conditions: [{ op: 'is', field: 'payee', value: 'ruled' }],
      actions: [{ op: 'set', field: 'category', value: 'travel' }],
    });
    expect((await review.askAi()).changed).toBe(1);
    expect((await itemsById(review)).get('t3')?.suggestion).toMatchObject({
      category: 'travel',
      source: 'rule',
    });
    expect((await review.askAi()).changed).toBe(0);
    expect(asked).toHaveLength(1);

    // Without the rule its suggestion goes, and the AI may be asked.
    if (typeof rule !== 'string') throw new Error('rule not made');
    await deleteRule(rule);
    await review.askAi();
    expect(asked[1].transactions).toEqual(['bank-t3']);
    expect((await itemsById(review)).get('t3')?.suggestion?.source).toBe('ai');
  });

  it('accepts exactly what was shown, even as corrections add up', async () => {
    const review = aiService();
    await review.askAi();
    // The first two teach "travel"; the third was shown as Groceries.
    await review.approve([
      { id: 't1', category: 'travel' },
      { id: 't2', category: 'travel' },
      { id: 't3', shown: 'food' },
    ]);
    expect(await categoryOf('t3')).toBe('food');
  });

  it('does not bring a dismissed suggestion back, even once the charge posts', async () => {
    const review = aiService();
    await review.askAi();
    await review.reject([{ id: 't1', shown: 'food' }]);
    await review.askAi();
    expect((await itemsById(review)).get('t1')?.state).toBe('rejected');
    expect(asked).toHaveLength(1);

    // Posting moves the date and the amount: another version of the row.
    await db.updateTransaction({ id: 't1', date: '2026-11-20', amount: -1300 });
    await review.askAi();
    const posted = (await itemsById(review)).get('t1');
    expect(posted?.suggestion).toBeUndefined();
    expect(await categoryOf('t1')).toBeNull();

    // A suggestion accepted and then undone was turned down too.
    const { batch } = await review.approve([{ id: 't2', shown: 'food' }]);
    await review.undo(batch);
    await db.updateTransaction({ id: 't2', date: '2026-11-21' });
    await review.askAi();
    expect((await itemsById(review)).get('t2')?.suggestion).toBeUndefined();
  });

  it('asks again when the person does, leaving out only what they turned down', async () => {
    const review = aiService();
    await review.askAi();
    await review.reject([{ id: 't1', shown: 'food' }]);
    const { batch } = await review.approve([{ id: 't2', shown: 'food' }]);
    await review.undo(batch);

    // Nobody asked: both stay as they are.
    await review.askAi();
    expect(asked).toHaveLength(1);

    answerAbout = id => isCalled(id === 'bank-t1' ? 'Health' : 'Travel');
    expect((await review.askAi(['t1', 't2'])).changed).toBe(2);
    expect(asked.at(-1)).toMatchObject({
      transactions: expect.arrayContaining(['bank-t1', 'bank-t2']),
      categories: ['Travel'],
    });
    const items = await itemsById(review);
    expect(items.get('t1')?.newCategory).toBe('health');
    expect(items.get('t2')?.suggestion?.category).toBe('travel');
  });

  it('asks apart about rows that had different categories turned down', async () => {
    const review = aiService();
    await review.askAi();
    await review.reject([{ id: 't1', shown: 'food' }]);
    await db.updateTransaction({ id: 't2', amount: -1400 });
    answerAbout = () => ({ kind: 'abstained' });
    expect((await review.askAi(['t1', 't2'])).hasMore).toBe(true);
    expect((await review.askAi(['t1', 't2'])).hasMore).toBe(false);
    expect(
      asked.slice(1).map(a => [a.transactions, a.categories.length]),
    ).toEqual(
      expect.arrayContaining([
        [['bank-t1'], 1],
        [['bank-t2'], 2],
      ]),
    );
    // It has answered both, so pressing again asks nothing.
    await review.askAi(['t1', 't2']);
    expect(asked).toHaveLength(3);
  });

  it('asks about a row whose correction or rule was turned down', async () => {
    const review = aiService();
    await review.approve([
      { id: 't1', category: 'food' },
      { id: 't2', category: 'food' },
    ]);
    await review.queue();
    await review.reject([{ id: 't3', shown: 'food' }]);
    answerAbout = () => isCalled('Travel');
    await review.askAi(['t3']);
    expect(asked.at(-1)?.categories).toEqual(['Travel']);
    expect((await itemsById(review)).get('t3')?.suggestion).toMatchObject({
      category: 'travel',
      source: 'ai',
    });
    // The rule made of those corrections does not take it away again.
    await review.askAi();
    expect((await itemsById(review)).get('t3')?.suggestion?.category).toBe(
      'travel',
    );
  });

  it('never replaces a category chosen while it was thinking', async () => {
    const review = aiService();
    meanwhile = async () => {
      // The queue does not wait for the answer.
      await review.approve([{ id: 't1', category: 'travel' }]);
      await db.updateTransaction({ id: 't2', amount: -9900 });
    };
    expect((await review.askAi()).changed).toBe(1);
    expect(await categoryOf('t1')).toBe('travel');
    const items = await itemsById(review);
    expect(items.has('t1')).toBe(false);
    // The answer was about another version of t2.
    expect(items.get('t2')?.suggestion).toBeUndefined();
    expect(items.get('t3')?.suggestion?.source).toBe('ai');
  });

  it('drops answers when another person or budget is open by then', async () => {
    let person = scope;
    const review = aiService(() => person);
    meanwhile = async () => {
      person = reviewScope('budget-one', 'person-b');
    };
    expect((await review.askAi()).changed).toBe(0);
    expect((await itemsById(review)).get('t1')?.suggestion).toBeUndefined();
    person = scope;
    expect((await itemsById(review)).get('t1')?.suggestion).toBeUndefined();
  });

  it("refuses a category that is not one of the owner's", async () => {
    // Two share a name, so a name alone cannot tell which.
    await db.insertCategory({
      id: 'travel-2',
      name: 'Travel ',
      cat_group: 'g',
    });
    answerAbout = id => isCalled(id === 'bank-t1' ? 'Offshore' : 'Travel');
    const review = aiService();
    expect((await review.askAi()).changed).toBe(0);
    expect(asked[0].categories).not.toContain('Travel');
    for (const item of (await itemsById(review)).values()) {
      expect(item.suggestion).toBeUndefined();
    }
  });

  it('asks once about what it cannot know, and again about what went wrong', async () => {
    const kinds = { 'bank-t1': 'skipped', 'bank-t2': 'abstained' } as const;
    answerAbout = id =>
      id in kinds
        ? { kind: kinds[id as keyof typeof kinds] }
        : { kind: 'invalid' };
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const review = aiService();
      await review.askAi();
      await review.askAi();
      expect(asked).toHaveLength(1);
      vi.setSystemTime(Date.now() + 31_000);
      await review.askAi();
      expect(asked[1].transactions).toEqual(['bank-t3']);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [
      'another model',
      async () => {
        if ('data' in settings) settings.data.geminiModel = 'fixture-two';
      },
    ],
    [
      'another category',
      async () => {
        await db.insertCategory({ id: 'pets', name: 'Pets', cat_group: 'g' });
      },
    ],
  ])('asks again about what got no answer, after %s', async (_name, change) => {
    const unsure = 'bank-t1';
    answerAbout = id => ({ kind: id === unsure ? 'abstained' : 'invalid' });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const review = aiService();
      for (let i = 0; i < 7; i++) {
        await review.askAi();
        vi.setSystemTime(Date.now() + 3_700_000);
      }
      // Five times for the unusable answers, once for the unsure one.
      expect(asked).toHaveLength(5);
      await change();
      answerAbout = () => isCalled('Groceries');
      expect((await review.askAi()).changed).toBe(3);
      expect(asked[5].transactions).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks again about skipped rows when the provider changes', async () => {
    answerAbout = () => ({ kind: 'skipped' });
    const review = aiService();
    await review.askAi();
    await review.askAi();
    expect(asked).toHaveLength(1);
    // A model at home may be asked about more than Google may.
    if ('data' in settings) settings.data.provider = 'local';
    await review.askAi();
    expect(asked).toHaveLength(2);
  });

  it.each([
    ['accepted', undefined],
    ['passed over for another', 'travel'],
  ])(
    'does not bring back a suggestion that was %s, once the category is cleared by hand',
    async (_name, category) => {
      const review = aiService();
      await review.askAi();
      await review.approve([
        category ? { id: 't1', category } : { id: 't1', shown: 'food' },
      ]);
      await db.updateTransaction({ id: 't1', category: null });
      expect((await itemsById(review)).get('t1')?.suggestion).toBeUndefined();
      await review.askAi();
      expect((await itemsById(review)).get('t1')?.suggestion).toBeUndefined();
    },
  );

  it('neither sends nor suggests a category in a hidden group', async () => {
    await db.insertCategoryGroup({ id: 'h', name: 'Private', hidden: 1 });
    await db.insertCategory({ id: 'secret', name: 'Secret', cat_group: 'h' });
    answerAbout = () => isCalled('Secret');
    const review = aiService();
    expect((await review.askAi()).changed).toBe(0);
    expect(asked[0].categories).not.toContain('Secret');
    await review.approve([{ id: 't1', category: 'secret' }]);
    expect(await categoryOf('t1')).toBeNull();
  });

  it('says so instead of asking with more categories than the server takes', async () => {
    for (let i = 0; i < 300; i++) {
      await db.insertCategory({
        id: `c${i}`,
        name: `Category ${i}`,
        cat_group: 'g',
      });
    }
    expect((await aiService().askAi()).stopped).toEqual({
      reason: 'not-allowed',
      problem: 'too-many-categories',
    });
    expect(asked).toEqual([]);
  });

  /** A rule for a payee of its own, which `id` gets. */
  async function ruleFor(id: string, conditions?: object[]) {
    await db.insertPayee({ id: 'ruled', name: 'Ruled shop' });
    await db.updateTransaction({ id, payee: 'ruled' });
    return insertRule({
      stage: null,
      conditionsOp: 'and',
      conditions: (conditions ?? [
        { op: 'is', field: 'payee', value: 'ruled' },
      ]) as RuleConditionEntity[],
      actions: [{ op: 'set', field: 'category', value: 'travel' }],
    });
  }

  it('applies only the suggestion that was on screen', async () => {
    const review = aiService();
    await review.askAi();
    // Groceries, from the AI, is on screen when a rule takes its place.
    await ruleFor('t1');
    await review.askAi();
    expect(
      await review.approve([
        { id: 't1', shown: 'food' },
        { id: 't2', shown: 'food' },
      ]),
    ).toMatchObject({
      applied: ['t2'],
      failed: [{ id: 't1', error: 'suggestion-changed' }],
    });
    expect(await categoryOf('t1')).toBeNull();
    // Nor is a suggestion dismissed that was never seen.
    expect(await review.reject([{ id: 't1', shown: 'food' }])).toEqual({
      failed: [{ id: 't1', error: 'suggestion-changed' }],
    });
    expect((await itemsById(review)).get('t1')?.suggestion?.source).toBe(
      'rule',
    );

    // The other way round: the rule's is on screen, then the AI's again.
    for (const rule of getRules()) await deleteRule(rule.id);
    await review.askAi();
    expect((await itemsById(review)).get('t1')?.suggestion?.source).toBe('ai');
    expect(
      (await review.approve([{ id: 't1', shown: 'travel' }])).failed,
    ).toEqual([{ id: 't1', error: 'suggestion-changed' }]);
    expect(await categoryOf('t1')).toBeNull();
  });

  it.each([
    [
      'passed over, once the category is cleared by hand',
      async (review: ReturnType<typeof aiService>) => {
        await review.approve([{ id: 't1', category: 'food' }]);
        await db.updateTransaction({ id: 't1', category: null });
      },
    ],
    [
      'dismissed, once the bank changes the row',
      async (review: ReturnType<typeof aiService>) => {
        await review.reject([{ id: 't1', shown: 'travel' }]);
        await db.updateTransaction({ id: 't1', date: '2026-11-20' });
      },
    ],
  ])(
    'does not bring back a rule suggestion that was %s',
    async (_name, turnDown) => {
      const review = aiService();
      await ruleFor('t1');
      await review.askAi();
      expect((await itemsById(review)).get('t1')?.suggestion?.source).toBe(
        'rule',
      );
      await turnDown(review);
      await review.askAi();
      expect((await itemsById(review)).get('t1')?.suggestion).toBeUndefined();
      // Still the rule's to decide, so the AI is not asked instead.
      for (const { transactions } of asked) {
        expect(transactions).not.toContain('bank-t1');
      }
    },
  );

  it('follows a rule that reads the notes when they are edited', async () => {
    const review = aiService();
    await ruleFor('t1', [{ op: 'contains', field: 'notes', value: 'trip' }]);
    await db.updateTransaction({ id: 't1', notes: 'work trip' });
    await review.askAi();
    expect((await itemsById(review)).get('t1')?.suggestion?.source).toBe(
      'rule',
    );
    await db.updateTransaction({ id: 't1', notes: 'lunch' });
    await review.askAi();
    expect((await itemsById(review)).get('t1')?.suggestion?.source).toBe('ai');
    await db.updateTransaction({ id: 't1', notes: 'trip again' });
    await review.askAi();
    expect((await itemsById(review)).get('t1')?.suggestion?.source).toBe(
      'rule',
    );
  });

  it('keeps what it got before a limit, and leaves the rest waiting', async () => {
    stopped = { reason: 'rate-limited', problem: 'daily-cap' };
    answerAbout = id => (id === 'bank-t1' ? isCalled('Groceries') : undefined);
    const review = aiService();
    expect(await review.askAi()).toEqual({
      changed: 1,
      hasMore: false,
      stopped,
    });
    const items = await itemsById(review);
    expect(items.get('t1')?.state).toBe('suggested');
    expect(items.get('t2')?.state).toBe('pending');
    stopped = null;
    answerAbout = () => isCalled('Travel');
    expect((await review.askAi()).changed).toBe(2);
    expect(asked[1].transactions).toHaveLength(2);
  });

  it('goes through a long queue a hundred at a time', async () => {
    for (let i = 0; i < 120; i++) {
      await db.insertTransaction({
        id: `many-${i}`,
        account: 'checking',
        payee: 'market',
        amount: -100 - i,
        date: '2026-11-01',
        imported_id: `big-money:many-${i}`,
      });
    }
    const review = aiService();
    expect(await review.askAi()).toMatchObject({ changed: 100, hasMore: true });
    expect(await review.askAi()).toMatchObject({ changed: 23, hasMore: false });
  });

  it('applies what is suggested for the named transactions, unseen', async () => {
    await db.updateTransaction({ id: 'done', category: 'food' });
    const review = aiService();
    await review.askAi();
    expect(await review.applySuggestions(['t1', 't2', 'done', 'zero'])).toEqual(
      { count: 2, left: 0 },
    );
    expect(await categoryOf('t1')).toBe('food');
    expect(await categoryOf('t3')).toBeNull();
    // Not the person's own choice, so no rule comes of it.
    expect(getRules()).toEqual([]);

    await review.reject([{ id: 't3', shown: 'food' }]);
    expect(await review.applySuggestions(['t3'])).toEqual({
      count: 0,
      left: 1,
    });
  });

  describe('categorizing what bank sync adds', () => {
    const turn = (value: 'true' | 'false') =>
      db.update('preferences', { id: 'auto-categorize', value });
    const listed = async () =>
      (await listAutomatic()).map(batch => batch.items.map(i => i.id).sort());

    it('does nothing until it is turned on', async () => {
      const review = aiService();
      expect(await review.categorizeArrivals(['t1'])).toEqual({ count: 0 });
      await turn('true');
      await turn('false');
      expect(await review.categorizeArrivals(['t1'])).toEqual({ count: 0 });
      expect(asked).toEqual([]);
      expect(await categoryOf('t1')).toBeNull();
    });

    it('categorizes the arrivals only, unseen, and lists them', async () => {
      await turn('true');
      expect(
        await aiService().categorizeArrivals(['t1', 't2', 'done']),
      ).toEqual({ count: 2 });
      expect(await categoryOf('t1')).toBe('food');
      expect(await categoryOf('t3')).toBeNull();
      expect(await categoryOf('done')).toBe('travel');
      expect(getRules()).toEqual([]);
      expect(await listed()).toEqual([['t1', 't2']]);
      const [run] = await listAutomatic();
      expect(run.kind).toBe('automatic');
      expect(run.items[0]).toMatchObject({
        payee: 'Corner market',
        account: 'checking',
        amount: -1250,
        category: 'food',
        source: 'ai',
        model: 'fixture-model',
      });
    });

    it('lists what Categorize applied unseen, and never what was seen', async () => {
      const review = aiService();
      await review.askAi();
      await review.approve([{ id: 't1', shown: 'food' }], { seen: true });
      await review.approve([{ id: 't2', category: 'travel' }]);
      expect(await listAutomatic()).toEqual([]);

      await review.approve([{ id: 't3', shown: 'food' }]);
      const [run] = await listAutomatic();
      expect(run.kind).toBe('categorize');
      expect(run.items.map(i => [i.id, i.source])).toEqual([['t3', 'ai']]);
    });

    it('lists what Categorize applied in an account', async () => {
      const review = aiService();
      await review.askAi();
      expect(await review.applySuggestions(['t1'])).toEqual({
        count: 1,
        left: 0,
      });
      expect(await listAutomatic()).toMatchObject([
        {
          kind: 'categorize',
          items: [{ id: 't1', category: 'food', source: 'ai' }],
        },
      ]);
    });

    it('lists arrivals a rule categorized, with automatic categorizing off', async () => {
      await db.insertPayee({ id: 'ruled', name: 'Ruled shop' });
      await insertRule({
        stage: null,
        conditionsOp: 'and',
        conditions: [{ op: 'is', field: 'payee', value: 'ruled' }],
        actions: [{ op: 'set', field: 'category', value: 'travel' }],
      });
      await db.updateTransaction({
        id: 't1',
        payee: 'ruled',
        category: 'travel',
      });
      // Categorized as it came, but not as any rule says.
      await db.updateTransaction({
        id: 't2',
        payee: 'ruled',
        category: 'food',
      });
      await db.updateTransaction({ id: 't3', category: 'food' });

      expect(await aiService().categorizeArrivals(['t1', 't2', 't3'])).toEqual({
        count: 0,
      });
      expect(asked).toEqual([]);
      const [run] = await listAutomatic();
      expect(run.kind).toBe('saved');
      expect(run.items).toMatchObject([
        { id: 't1', category: 'travel', source: 'rule', model: null },
      ]);
      expect(run.items).toHaveLength(1);
    });

    it('drops what the owner confirms from the list, and leaves its category', async () => {
      await turn('true');
      await aiService().categorizeArrivals(['t1', 't2']);
      expect(await confirmAutomatic({ ids: ['t1', 'done'] })).toEqual({
        confirmed: 1,
      });
      expect(await listed()).toEqual([['t2']]);
      expect(await categoryOf('t1')).toBe('food');
      expect(await confirmAutomatic({ ids: ['t2'] })).toEqual({
        confirmed: 1,
      });
      expect(await listAutomatic()).toEqual([]);
      expect(await categoryOf('t2')).toBe('food');
    });

    it('puts back what the owner confirmed when the app undoes it', async () => {
      await turn('true');
      await aiService().categorizeArrivals(['t1', 't2']);
      await app.handlers['categorization-automatic-confirm']({ ids: ['t1'] });
      expect(await listed()).toEqual([['t2']]);
      await undo();
      expect(await listed()).toEqual([['t1', 't2']]);
      await redo();
      expect(await listed()).toEqual([['t2']]);
    });

    it("changes one as the owner's choice, which can save the payee's category", async () => {
      await turn('true');
      const review = aiService();
      await review.categorizeArrivals(['t1', 't2', 't3']);
      // The payee's other transactions agree with the correction.
      await db.updateTransaction({ id: 'child', category: 'travel' });
      const first = await review.changeApplied('t1', 'travel');
      expect(first).toMatchObject({ applied: ['t1'], saved: [] });
      expect(await categoryOf('t1')).toBe('travel');
      expect(await listed()).toEqual([['t2', 't3']]);

      // Two choices that agree save the category, as in the queue.
      const second = await review.changeApplied('t2', 'travel');
      expect(second?.saved).toEqual([
        { payee: 'Corner market', category: 'Travel' },
      ]);
      expect(getRules()).toHaveLength(1);

      // Changed elsewhere since: nothing is done.
      await db.updateTransaction({ id: 't3', category: 'travel' });
      expect(await review.changeApplied('t3', 'food')).toBeNull();
      expect(await categoryOf('t3')).toBe('travel');
    });

    it('reads records from before kinds and reasons were kept', async () => {
      await db.updateTransaction({ id: 't1', category: 'food' });
      await recordRun('old', {
        at: new Date().toISOString(),
        items: { t1: 'food' },
      });
      expect(await listAutomatic()).toMatchObject([
        {
          kind: 'automatic',
          items: [{ id: 't1', source: null, model: null }],
        },
      ]);
    });

    it('stops if it is turned off while the AI thinks', async () => {
      await turn('true');
      meanwhile = () => turn('false');
      expect(await aiService().categorizeArrivals(['t1'])).toEqual({
        count: 0,
      });
      expect(await categoryOf('t1')).toBeNull();
      expect(await listed()).toEqual([]);
    });

    it('leaves a category chosen while the AI thinks', async () => {
      await turn('true');
      meanwhile = () => db.updateTransaction({ id: 't1', category: 'travel' });
      await aiService().categorizeArrivals(['t1', 't2']);
      expect(await categoryOf('t1')).toBe('travel');
      expect(await listed()).toEqual([['t2']]);
    });

    it('takes back only what still has the automatic category', async () => {
      await turn('true');
      await aiService().categorizeArrivals(['t1', 't2', 't3']);
      await db.updateTransaction({ id: 't2', category: 'travel' });
      expect(await listed()).toEqual([['t1', 't3']]);
      expect(await undoAutomatic({ ids: ['t1', 't2', 'done'] })).toEqual({
        undone: 1,
      });
      expect(await categoryOf('t1')).toBeNull();
      expect(await categoryOf('t2')).toBe('travel');
      expect(await categoryOf('done')).toBe('travel');
      expect(await listed()).toEqual([['t3']]);
    });

    it('lists a run for 30 days, and drops its record after', async () => {
      await db.updateTransaction({ id: 't1', category: 'food' });
      await recordRun('old', {
        at: '2026-10-01T12:00:00.000Z',
        items: { t1: 'food' },
      });
      const at = (day: string) => listAutomatic(Date.parse(day));
      expect(await at('2026-10-30T12:00:00.000Z')).toHaveLength(1);
      expect(await at('2026-11-02T12:00:00.000Z')).toEqual([]);
      await recordRun('new', { at: '2026-11-02T12:00:00.000Z', items: {} });
      expect(await at('2026-10-30T12:00:00.000Z')).toEqual([]);
    });
  });

  it("tells the server's log what came of a round, in counts and codes", async () => {
    const review = aiService();
    await review.askAi();
    await review.askAi();
    await review.askAi();
    expect(reports).toEqual([
      {
        step: 'asked',
        trigger: 'review',
        waiting: 3,
        by_rule: 0,
        suggested: expect.any(Number),
        stopped: null,
        round: '0a1b2c3d',
      },
      // Nothing left to ask about is said once, not after every change.
      { step: 'asked', trigger: 'review', waiting: 0, stopped: null },
    ]);

    reports.length = 0;
    await review.applySuggestions(['t1']);
    if ('data' in settings) settings.data.enabled = false;
    await review.askAi(['t1']);
    expect(reports).toEqual([
      { step: 'applied', trigger: 'chosen', applied: 1, left: 0 },
      { step: 'asked', trigger: 'chosen', waiting: 0, stopped: 'off' },
    ]);
  });

  it('asks about the named transactions only', async () => {
    const review = aiService();
    expect(await review.askAi(['t2', 'gone'])).toEqual({
      changed: 1,
      hasMore: false,
      stopped: null,
    });
    expect(asked.map(a => a.transactions)).toEqual([['bank-t2']]);
    const items = await itemsById(review);
    expect(items.get('t2')?.suggestion?.category).toBe('food');
    expect(items.get('t1')?.suggestion).toBeUndefined();
  });

  it('asks again about what the server skipped or the model left, once every name may be sent', async () => {
    const review = aiService();
    answerAbout = id =>
      id === 'bank-t1'
        ? { kind: 'skipped' }
        : id === 'bank-t2'
          ? { kind: 'abstained' }
          : isCalled('Groceries');
    await review.askAi();
    await review.askAi();
    expect(asked).toHaveLength(1);

    if ('data' in settings) settings.data.sendAllNames = true;
    answerAbout = () => isCalled('Groceries');
    await review.askAi();
    expect(asked.slice(1).map(a => a.transactions.sort())).toEqual([
      ['bank-t1', 'bank-t2'],
    ]);
  });

  it('asks nothing when AI is off, and takes its suggestions along', async () => {
    const review = aiService();
    await review.askAi();
    if ('data' in settings) settings.data.enabled = false;
    expect(await review.askAi()).toEqual({
      changed: 3,
      hasMore: false,
      stopped: { reason: 'off', problem: null },
    });
    expect(asked).toHaveLength(1);
    for (const item of (await itemsById(review)).values()) {
      expect(item).toMatchObject({ state: 'pending' });
      expect(item.suggestion).toBeUndefined();
    }
    // Off was not a dismissal.
    if ('data' in settings) settings.data.enabled = true;
    expect((await review.askAi()).changed).toBe(3);
  });

  it('leaves the queue as it was when the server cannot be reached', async () => {
    const review = aiService();
    const before = await review.queue();
    settings = { error: 'network-failure' };
    expect(await review.askAi()).toEqual({
      changed: 0,
      hasMore: false,
      stopped: { reason: 'no-server', problem: 'network-failure' },
    });
    expect(await review.queue()).toEqual(before);
    expect(
      (await review.approve([{ id: 't1', category: 'food' }])).applied,
    ).toEqual(['t1']);
  });
});

describe("the app's undo and redo", () => {
  beforeEach(() => clearUndo());

  // As the app's handlers run them: one undoable change each.
  const step = <T>(work: () => Promise<T>) => runMutator(() => withUndo(work));
  const journal = () =>
    JSON.parse(readFileSync(reviewStatePath(budgetDir, scope), 'utf8')) as {
      decisions: { transactionId: string; status: string }[];
    };
  const decided = () =>
    journal()
      .decisions.filter(d => d.status === 'applied')
      .map(d => d.transactionId)
      .sort();

  it('takes a choice back, journal and all, and redo makes it again', async () => {
    await step(() =>
      service().approve([
        { id: 't1', category: 'food' },
        { id: 't2', category: 'food' },
      ]),
    );
    expect(decided()).toEqual(['t1', 't2']);
    expect((await service().queue()).items[0]).toMatchObject({
      id: 't3',
      state: 'suggested',
    });

    await undo();
    expect(await categoryOf('t1')).toBeNull();
    expect(await categoryOf('t2')).toBeNull();
    expect(decided()).toEqual([]);
    const undone = await service().queue();
    expect(undone.items.map(item => item.id).sort()).toEqual([
      't1',
      't2',
      't3',
    ]);
    // Two choices taken back no longer suggest the third.
    expect(undone.items.find(item => item.id === 't3')?.suggestion).toBe(
      undefined,
    );

    await redo();
    expect(await categoryOf('t1')).toBe('food');
    expect(decided()).toEqual(['t1', 't2']);
    expect((await service().queue()).items[0]).toMatchObject({
      id: 't3',
      state: 'suggested',
    });
  });

  it('brings a dismissed suggestion back, and redo dismisses it again', async () => {
    await service().approve([
      { id: 't1', category: 'food' },
      { id: 't2', category: 'food' },
    ]);
    await service().queue();
    await step(() => service().reject([{ id: 't3', shown: 'food' }]));
    expect((await service().queue()).items[0]).toMatchObject({
      state: 'rejected',
    });

    await undo();
    expect((await service().queue()).items[0]).toMatchObject({
      id: 't3',
      state: 'suggested',
      suggestion: { category: 'food' },
    });
    // The suggestion can be accepted again, as before the dismissal.
    await redo();
    expect((await service().queue()).items[0]).toMatchObject({
      state: 'rejected',
    });
  });

  it('joins a split back together as one step', async () => {
    const result = await step(() =>
      service().split('t1', [
        { amount: -1000, category: 'food' },
        { amount: -250, category: 'travel' },
      ]),
    );
    expect('batch' in result).toBe(true);
    expect((await db.getTransaction('t1'))?.is_parent).toBeTruthy();

    await undo();
    expect((await db.getTransaction('t1'))?.is_parent).toBeFalsy();
    expect(decided()).toEqual([]);
    expect((await service().queue()).items.map(item => item.id).sort()).toEqual(
      ['t1', 't2', 't3'],
    );
  });
});
