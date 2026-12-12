import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import * as db from '#server/db';

import { createReviewService } from './service';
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
    expect(await service().reject(['t3'])).toEqual({ failed: [] });
    const rejected = await service().queue();
    expect(rejected.items[0]).toMatchObject({ id: 't3', state: 'rejected' });
    expect(await service().approve([{ id: 't3' }])).toMatchObject({
      applied: [],
      failed: [{ id: 't3', error: 'no-suggestion' }],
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
