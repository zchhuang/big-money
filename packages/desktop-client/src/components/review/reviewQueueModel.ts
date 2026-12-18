import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';
import { standardCategory } from '@actual-app/core/shared/categorization/standard-set';
import type { CategoryEntity } from '@actual-app/core/types/models';

/** An amount for a list: always signed, with a real minus (DESIGN.md). */
export function signedAmount(
  amount: number,
  format: (value: number) => string,
): string {
  const magnitude = format(Math.abs(amount));
  if (amount > 0) return `+${magnitude}`;
  if (amount < 0) return `−${magnitude}`;
  return magnitude;
}

/**
 * The rows an action applies to: the whole selection when the focused row is
 * part of it (or nothing is focused), otherwise just the focused row.
 */
export function actionTargets(
  items: ReviewQueueItem[],
  focusedId: string | null,
  selected: ReadonlySet<string>,
): ReviewQueueItem[] {
  if (selected.size > 0 && (!focusedId || selected.has(focusedId))) {
    return items.filter(item => selected.has(item.id));
  }
  const focused = items.find(item => item.id === focusedId);
  return focused ? [focused] : [];
}

export function hasSuggestion(item: ReviewQueueItem): boolean {
  return item.state === 'suggested' && !!item.suggestion;
}

/** The row to focus after moving by `step`, clamped to the list. */
export function moveFocus(
  items: readonly { id: string }[],
  focusedId: string | null,
  step: number,
): string | null {
  if (items.length === 0) return null;
  const index = items.findIndex(item => item.id === focusedId);
  if (index === -1) return items[step < 0 ? items.length - 1 : 0].id;
  return items[Math.max(0, Math.min(items.length - 1, index + step))].id;
}

/** After rows leave the queue, the row to focus: the next one that stayed. */
export function focusAfterRemoval(
  before: readonly { id: string }[],
  after: readonly { id: string }[],
  focusedId: string | null,
): string | null {
  if (!focusedId || after.some(item => item.id === focusedId)) {
    return focusedId;
  }
  const remaining = new Set(after.map(item => item.id));
  const start = Math.max(
    0,
    before.findIndex(item => item.id === focusedId),
  );
  for (const item of before.slice(start)) {
    if (remaining.has(item.id)) return item.id;
  }
  return after.length > 0 ? after[after.length - 1].id : null;
}

export type SplitLineDraft = { amount: string; category: string | null };

export type SplitPlan = {
  /** Signed amounts in the transaction's own direction, or null if unread. */
  amounts: (number | null)[];
  /** What is left to place, signed like the transaction. */
  remaining: number;
  /** The line that takes the remainder because its amount is blank. */
  fillIndex: number | null;
  isValid: boolean;
};

/**
 * Reads split lines typed as magnitudes in the transaction's direction. One
 * blank line takes whatever is left, so a two-way split needs one number.
 */
export function planSplit(
  total: number,
  lines: SplitLineDraft[],
  parse: (text: string) => number | null,
): SplitPlan {
  const sign = total < 0 ? -1 : 1;
  const amounts = lines.map(line =>
    line.amount.trim() === ''
      ? null
      : (() => {
          const value = parse(line.amount);
          return value === null ? null : sign * Math.abs(value);
        })(),
  );
  const blanks = lines
    .map((line, index) => (line.amount.trim() === '' ? index : -1))
    .filter(index => index !== -1);
  const placed = amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const fillIndex = blanks.length === 1 ? blanks[0] : null;
  if (fillIndex !== null) amounts[fillIndex] = total - placed;
  const remaining =
    total - amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const unreadable = lines.some(
    (line, index) => line.amount.trim() !== '' && amounts[index] === null,
  );
  return {
    amounts,
    remaining,
    fillIndex,
    isValid:
      lines.length >= 2 &&
      !unreadable &&
      remaining === 0 &&
      amounts.every(
        value => value !== null && value !== 0 && value * sign > 0,
      ) &&
      lines.every(line => line.category !== null),
  };
}

/** A standard category the person does not have, and what would go in it. */
export type NewCategoryGroup = {
  key: string;
  name: string;
  items: ReviewQueueItem[];
};

/** What an AI would add, the one with the most transactions first. */
export function newCategoryGroups(
  items: readonly ReviewQueueItem[],
): NewCategoryGroup[] {
  const groups = new Map<string, NewCategoryGroup>();
  for (const item of items) {
    const category =
      item.newCategory && !hasSuggestion(item)
        ? standardCategory(item.newCategory)
        : undefined;
    if (!category) continue;
    const { key, name } = category;
    const group = groups.get(key) ?? { key, name, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
}

/** With fewer than this to choose from, an AI often finds nothing that fits. */
const FEW_CATEGORIES = 8;

/** Whether an AI passed on something, with little to choose from. */
export function hasTooFewCategories(
  items: readonly ReviewQueueItem[],
  categories: readonly CategoryEntity[],
) {
  const spending = categories.filter(c => !c.is_income && !c.hidden);
  return (
    spending.length < FEW_CATEGORIES &&
    items.some(item => item.state === 'abstained')
  );
}

/** A derived row (an opening, a fee) has a second colon: AI never sees it. */
const LINKED_BANK_ROW = /^big-money:[^:]+$/;

/** Why a row has no suggestion although the AI was working. */
export type LeftReason =
  | 'new-category'
  | 'unsure'
  | 'no-answer'
  | 'dismissed'
  | 'not-bank'
  | 'not-asked';

export function whyLeft({
  importedId,
  state,
  newCategory,
}: Pick<ReviewQueueItem, 'importedId' | 'state' | 'newCategory'>): LeftReason {
  if (newCategory) return 'new-category';
  if (!LINKED_BANK_ROW.test(importedId ?? '')) return 'not-bank';
  switch (state) {
    case 'abstained':
      return 'unsure';
    case 'rejected':
      return 'dismissed';
    case 'retry':
      return 'no-answer';
    default:
      return 'not-asked';
  }
}
