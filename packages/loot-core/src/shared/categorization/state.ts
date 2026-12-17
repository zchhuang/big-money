import type { ReviewState } from './types';

export function emptyReviewState(scope: string): ReviewState {
  return { version: 1, scope, entries: [], decisions: [] };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isSuggestion(value: unknown): boolean {
  return (
    record(value) &&
    typeof value.category === 'string' &&
    ((value.confidence === undefined && value.source === 'ai') ||
      (typeof value.confidence === 'number' &&
        Number.isFinite(value.confidence) &&
        value.confidence >= 0 &&
        value.confidence <= 1)) &&
    typeof value.explanation === 'string' &&
    value.explanation.length <= 240 &&
    ['correction', 'local-model', 'ai', 'rule'].includes(
      String(value.source),
    ) &&
    optionalString(value.model) &&
    optionalString(value.promptVersion)
  );
}

/**
 * Checks saved feedback before it is used or written. Corrupt or unsupported
 * state fails closed rather than silently forgetting decisions.
 */
export function validateReviewState(
  value: unknown,
  scope: string,
): asserts value is ReviewState {
  if (
    !record(value) ||
    value.version !== 1 ||
    value.scope !== scope ||
    !Array.isArray(value.entries) ||
    !Array.isArray(value.decisions)
  ) {
    throw new Error(
      'Invalid categorization state; restore its backup rather than resetting feedback.',
    );
  }
  for (const entry of value.entries) {
    if (
      !record(entry) ||
      typeof entry.transactionId !== 'string' ||
      typeof entry.fingerprint !== 'string' ||
      !['pending', 'suggested', 'rejected', 'retry', 'abstained'].includes(
        String(entry.state),
      ) ||
      !Number.isInteger(entry.attempts) ||
      Number(entry.attempts) < 0 ||
      (entry.retryAt !== undefined &&
        (typeof entry.retryAt !== 'number' ||
          !Number.isFinite(entry.retryAt))) ||
      (entry.dismissed !== undefined &&
        !(
          Array.isArray(entry.dismissed) &&
          entry.dismissed.every(id => typeof id === 'string')
        )) ||
      !optionalString(entry.askedWith) ||
      !optionalString(entry.newCategory) ||
      (entry.suggestion !== undefined && !isSuggestion(entry.suggestion))
    ) {
      throw new Error('Invalid categorization review entry');
    }
  }
  for (const decision of value.decisions) {
    if (
      !record(decision) ||
      typeof decision.id !== 'string' ||
      typeof decision.transactionId !== 'string' ||
      typeof decision.account !== 'string' ||
      !(decision.payee === null || typeof decision.payee === 'string') ||
      !['income', 'expense'].includes(String(decision.direction)) ||
      !(decision.previous === null || typeof decision.previous === 'string') ||
      typeof decision.category !== 'string' ||
      typeof decision.fingerprint !== 'string' ||
      !['applying', 'applied', 'undoing', 'undone', 'conflicted'].includes(
        String(decision.status),
      ) ||
      typeof decision.createdAt !== 'string' ||
      (decision.suggestion !== undefined &&
        !isSuggestion(decision.suggestion)) ||
      !optionalString(decision.batch) ||
      !optionalString(decision.splitParent) ||
      !(decision.seen === undefined || decision.seen === true)
    ) {
      throw new Error('Invalid categorization decision');
    }
  }
  if (
    value.declinedCategories !== undefined &&
    !(
      Array.isArray(value.declinedCategories) &&
      value.declinedCategories.every(key => typeof key === 'string')
    )
  ) {
    throw new Error('Invalid declined categories');
  }
  if (value.savedRules === undefined) return;
  if (
    !Array.isArray(value.savedRules) ||
    !value.savedRules.every(
      saved =>
        record(saved) &&
        typeof saved.batch === 'string' &&
        typeof saved.ruleId === 'string' &&
        typeof saved.category === 'string' &&
        (saved.previous === null || typeof saved.previous === 'string'),
    )
  ) {
    throw new Error('Invalid saved categorization rule');
  }
}
