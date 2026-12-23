import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { batchMessages } from '#server/sync';
import {
  DISMISSED_SPENDING_PREF,
  parseDismissedSpending,
  parseSortedSpending,
  serializeDismissedSpending,
  serializeSortedSpending,
  SORTED_SPENDING_PREF,
} from '#shared/outside-month';
import { q } from '#shared/query';
import type {
  SortPaymentInput,
  SpendingKind,
} from '#shared/suggested-budget/models';
import { aYearAfter } from '#shared/suggested-budget/yearly';

import {
  makeOutsideMonth,
  planOutsideMonth,
  readPref,
  seedPref,
} from './outside-month';
import { categorizeYearly, makeYearly, planYearly } from './yearly-schedules';
import type { MadeSchedule } from './yearly-schedules';

/**
 * Remembers what a payment is, or with null forgets it. The payment itself
 * is not changed.
 */
export async function rememberSpending({
  transactionId,
  kind,
}: {
  transactionId: string;
  kind: SpendingKind | null;
}): Promise<void> {
  const { [transactionId]: _, ...others } = parseSortedSpending(
    await readPref(SORTED_SPENDING_PREF),
  );
  await seedPref(SORTED_SPENDING_PREF, serializeSortedSpending({}));
  await db.update('preferences', {
    id: SORTED_SPENDING_PREF,
    value: serializeSortedSpending(
      kind == null ? others : { ...others, [transactionId]: kind },
    ),
  });
}

async function dismissPayment(transactionId: string): Promise<void> {
  const dismissed = parseDismissedSpending(
    await readPref(DISMISSED_SPENDING_PREF),
  );
  await seedPref(DISMISSED_SPENDING_PREF, serializeDismissedSpending([]));
  await db.update('preferences', {
    id: DISMISSED_SPENDING_PREF,
    value: serializeDismissedSpending([...dismissed, transactionId]),
  });
}

/**
 * The person's answer for one new payment (L064), as one undoable change.
 * Nothing is written when the payment is gone or has another category than
 * the one they saw.
 *
 * A payment moved outside the month is not remembered as sorted too: its
 * category says it, so moving it back by hand puts it back in the month.
 */
export async function sortPayment({
  transactionId,
  category,
  answer,
}: SortPaymentInput): Promise<{ error: 'changed' } | null> {
  const { data } = (await aqlQuery(
    q('transactions')
      .filter({ id: transactionId })
      .options({ splits: 'inline' })
      .select(['category', 'payee', 'amount', 'date']),
  )) as {
    data: Array<{
      category: string | null;
      payee: string | null;
      amount: number;
      date: string;
    }>;
  };
  const payment = data.at(0);
  if (payment == null || payment.category !== category) {
    return { error: 'changed' };
  }

  switch (answer) {
    case 'dismissed':
      await dismissPayment(transactionId);
      break;
    case 'usual':
      await rememberSpending({ transactionId, kind: 'usual' });
      break;
    case 'yearly': {
      const toMake = await planYearly([
        {
          transactionId,
          payee: payment.payee,
          category,
          amount: 0 - payment.amount,
          nextDate: aYearAfter(payment.date),
        },
      ]);
      // Before the batch, whose writes all go on the undo stack at its end.
      await seedPref(SORTED_SPENDING_PREF, serializeSortedSpending({}));
      let made: MadeSchedule[] = [];
      await batchMessages(async () => {
        await rememberSpending({ transactionId, kind: 'yearly' });
        made = await makeYearly(toMake);
      });
      await categorizeYearly(made);
      break;
    }
    case 'oneOff':
    case 'moved': {
      const outside = await planOutsideMonth();
      await batchMessages(async () => {
        await makeOutsideMonth(outside);
        await db.updateTransaction({
          id: transactionId,
          category:
            answer === 'moved' ? outside.movedCategory : outside.oneOffCategory,
        });
      });
      break;
    }
    default:
      answer satisfies never;
  }
  return null;
}
