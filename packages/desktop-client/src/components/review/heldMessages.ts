import type { HeldRow } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

/** Why bank sync holds a row back, and what would let it through. */
export type HeldSentence = { why: string; ends: string };

/**
 * The held list's sentences (W2.3 slice 2), by what the bank wants to do
 * (change or add, remove, set the starting balance) and why bank sync
 * leaves it. Present tense: the list is what bank sync would hold if it ran
 * now. Bank sync itself changes nothing here, so a hold that waits for
 * another device's rows ends when this budget syncs, not when bank sync
 * runs again.
 */
export function describeHeld(t: TFunction, row: HeldRow): HeldSentence {
  if (row.kind === 'removal') return describeRemoval(t, row);
  if (row.kind === 'opening') return describeOpening(t, row);
  if (row.kind === 'valuation') return describeValuation(t, row);
  switch (row.reason) {
    case 'locked':
      return {
        why: t(
          'You reconciled this transaction, so bank sync does not change it.',
        ),
        ends: t('Unreconcile it to let the change in, or keep it as it is.'),
      };
    case 'split':
      return {
        why: t(
          'You split this transaction, so bank sync does not change its amount.',
        ),
        ends: t('Change the split to the new amount, or remove the split.'),
      };
    case 'missing-row':
      return {
        why: t(
          'Another device added this transaction, and it has not reached this budget yet.',
        ),
        ends: syncs(t),
      };
    case 'duplicate-rows':
      return {
        why: t(
          'This transaction is in your budget more than once, so bank sync changes neither copy.',
        ),
        ends: t('Delete the copy you do not want.'),
      };
    case 'mapping-conflict':
      // With no row here, the sync found only a deleted copy, and that copy
      // is not the row it wrote (decide.ts): the row it wrote is still to
      // arrive from another device.
      return row.rowId
        ? {
            why: t(
              'Bank sync wrote this transaction to a different row, so it leaves this one alone.',
            ),
            ends: t(
              'If you made this copy, delete it. Otherwise it clears once this budget syncs.',
            ),
          }
        : {
            why: t(
              'A copy of this transaction was deleted here, and the row bank sync wrote has not reached this budget yet.',
            ),
            ends: syncs(t),
          };
    case 'account-unavailable':
      return row.rowId
        ? {
            why: t('Its account is closed, so bank sync does not change it.'),
            ends: t('Reopen the account to let the change in.'),
          }
        : {
            why: t(
              'Its account is closed or deleted, so bank sync does not add it.',
            ),
            ends: elsewhere(t),
          };
    case 'on-budget':
      return onBudget(t);
    case 'value-incomplete':
      return valueIncomplete(t);
    default:
      return unknownReason(t, row.reason);
  }
}

function describeRemoval(t: TFunction, row: HeldRow): HeldSentence {
  const ends = t('Delete it yourself if it should go.');
  switch (row.reason) {
    case 'locked':
      return {
        why: t(
          'The bank removed this transaction, but you reconciled it, so bank sync keeps it.',
        ),
        ends,
      };
    case 'split':
      return {
        why: t(
          'The bank removed this transaction, but you split it, so bank sync keeps it.',
        ),
        ends,
      };
    case 'missing-row':
      return {
        why: t(
          'The bank removed a transaction another device added, which has not reached this budget yet.',
        ),
        ends: syncs(t),
      };
    case 'duplicate-rows':
      return {
        why: t(
          'The bank removed this transaction, but it is in your budget more than once, so bank sync keeps both.',
        ),
        ends: t('Delete the copies yourself if they should go.'),
      };
    case 'mapping-conflict':
      return {
        why: t(
          'The bank removed this transaction, but this copy is not the row bank sync wrote, so it keeps it.',
        ),
        ends,
      };
    case 'account-unavailable':
      return {
        why: t(
          'The bank removed this transaction, but its account is closed, so bank sync keeps it.',
        ),
        ends: t('Reopen the account to let the removal in, or delete it.'),
      };
    case 'on-budget':
      return onBudget(t);
    case 'value-incomplete':
      return valueIncomplete(t);
    default:
      return unknownReason(t, row.reason);
  }
}

function describeOpening(t: TFunction, row: HeldRow): HeldSentence {
  switch (row.reason) {
    case 'locked':
      return {
        why: t(
          'You reconciled the starting balance, so bank sync does not change it.',
        ),
        ends: t('Unreconcile it to let the change in, or keep it as it is.'),
      };
    case 'split':
      return {
        why: t(
          'You split the starting balance, so bank sync does not change it.',
        ),
        ends: t('Remove the split to let the change in.'),
      };
    case 'duplicate-rows':
      // Two copies, or one here while the copy bank sync recorded has not
      // arrived: the held row cannot tell which (openings.ts).
      return {
        why: t(
          'Bank sync cannot tell which copy of this starting balance is its own: there is more than one, or the one it wrote has not reached this budget yet.',
        ),
        ends: t(
          'If you see two, delete the one you do not want. Otherwise it clears once this budget syncs.',
        ),
      };
    case 'account-unavailable':
      return row.rowId
        ? {
            why: t(
              'The account is closed, so bank sync does not change its starting balance.',
            ),
            ends: t('Reopen the account to let the change in.'),
          }
        : {
            why: t(
              'The account is closed or deleted, so bank sync does not set its starting balance.',
            ),
            ends: elsewhere(t),
          };
    case 'missing-row':
    case 'mapping-conflict':
      // The opening the server recorded has not arrived, or it was never
      // written because other rows for the account have not (openings.ts).
      return {
        why: t(
          'Bank sync waits for rows for this account that another device wrote, which have not reached this budget yet.',
        ),
        ends: syncs(t),
      };
    case 'on-budget':
      return onBudget(t);
    case 'value-incomplete':
      return valueIncomplete(t);
    default:
      return unknownReason(t, row.reason);
  }
}

/** A month's change in an investment account's market value (W5.1). */
function describeValuation(t: TFunction, row: HeldRow): HeldSentence {
  switch (row.reason) {
    case 'locked':
      return {
        why: t(
          'You reconciled this market value change, so bank sync does not change it.',
        ),
        ends: t('Unreconcile it to let the change in, or keep it as it is.'),
      };
    case 'split':
      return {
        why: t(
          'You split this market value change, so bank sync does not change it.',
        ),
        ends: t('Remove the split to let the change in.'),
      };
    case 'duplicate-rows':
      return {
        why: t(
          'Bank sync cannot tell which copy of this market value change is its own: there is more than one, or the one it wrote has not reached this budget yet.',
        ),
        ends: t(
          'If you see two, delete the one you do not want. Otherwise it clears once this budget syncs.',
        ),
      };
    case 'account-unavailable':
      return row.rowId
        ? {
            why: t(
              'The account is closed, so bank sync does not change its market value.',
            ),
            ends: t('Reopen the account to let the change in.'),
          }
        : {
            why: t(
              'The account is closed or deleted, so bank sync does not record its market value.',
            ),
            ends: elsewhere(t),
          };
    case 'missing-row':
    case 'mapping-conflict':
      return {
        why: t(
          'Another device recorded this market value change, and it has not reached this budget yet.',
        ),
        ends: syncs(t),
      };
    case 'on-budget':
      return onBudget(t);
    case 'value-incomplete':
      return valueIncomplete(t);
    default:
      return unknownReason(t, row.reason);
  }
}

// A month whose change in market value is unknown: a holding had no price
// (W5.1). Only a valuation is held for it.
function valueIncomplete(t: TFunction): HeldSentence {
  return {
    why: t(
      'A holding in this investment account had no price this month, so its change in market value is not known. Bank sync does not record it.',
    ),
    ends: t('It is recorded once the price arrives, at a later sync.'),
  };
}

// An investment account's value in an on-budget account would count as
// income, so bank sync writes none of it there (W5.1).
function onBudget(t: TFunction): HeldSentence {
  return {
    why: t(
      'This is an investment account, and its budget account is on budget, where its value would count as income. Bank sync leaves it out.',
    ),
    ends: t(
      'In Bank Sync, map the investment account to an off-budget account.',
    ),
  };
}

function syncs(t: TFunction) {
  return t('It clears once this budget syncs.');
}

function elsewhere(t: TFunction) {
  return t(
    'Reopen the account, or map the bank account to another account in Bank Sync.',
  );
}

// A reason a newer server sends that this version does not know: the type
// keeps every switch above complete, and the user still gets a sentence.
function unknownReason(t: TFunction, reason: never): HeldSentence {
  return {
    why: t('Bank sync holds this transaction back ({{reason}}).', {
      reason: String(reason),
    }),
    ends: t('Update the app to see why.'),
  };
}

/** The error the list could not be read with: `local` is this budget's. */
export function describeHeldProblem(t: TFunction, error: string) {
  if (error === 'local') {
    return t(
      'Could not read what bank sync holds back from this budget. Try again, or reload the app.',
    );
  }
  if (error === 'network-failure') {
    return t(
      'Could not read what bank sync holds back: the server cannot be reached.',
    );
  }
  return t(
    'Could not read what bank sync holds back: the server answered with an error ({{error}}).',
    { error },
  );
}

/** When the list was read: the time, with the date unless it is today. */
export function describeCheckedAt(asOf: string, now = new Date()) {
  const at = new Date(asOf);
  const time = at.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (at.toDateString() === now.toDateString()) return time;
  const date = at.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  return `${date}, ${time}`;
}
