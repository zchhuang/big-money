import { useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { findNewPayments } from '@actual-app/core/shared/suggested-budget/classify';
import type { NewPaymentItem } from '@actual-app/core/shared/suggested-budget/classify';
import type { NewPaymentAnswer } from '@actual-app/core/shared/suggested-budget/models';

import { useOutsideMonthPrefs } from '#components/budget/one-offs/useOutsideMonth';
import { getTransferNames } from '#components/budget/suggest/transferNames';
import { useSpendingHistory } from '#components/budget/suggest/useSpendingHistory';
import { useAccounts } from '#hooks/useAccounts';
import { useCategories } from '#hooks/useCategories';
import { useFormat } from '#hooks/useFormat';
import { usePayees } from '#hooks/usePayees';

export type NewPayment = NewPaymentItem & { categoryName: string };

export type NewPaymentProblem = 'changed' | 'unavailable';

/**
 * New payments that look like a one-off or money moved, of the accounts the
 * lane covers, and the person's answers for them (L064). Nothing is written
 * until they answer, and each answer is one change on the app's undo.
 */
export function useNewPayments(accountIds: readonly string[] | null) {
  const today = monthUtils.currentDay();
  const format = useFormat();
  const history = useSpendingHistory(today);
  const { groups, sorted, dismissed } = useOutsideMonthPrefs();
  const { data: categories, isPlaceholderData } = useCategories();
  const { data: accounts = [] } = useAccounts();
  const { data: payees = [] } = usePayees();
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<NewPaymentProblem | null>(null);

  let items: NewPayment[] = [];
  if (history.kind === 'ready' && categories && !isPlaceholderData) {
    const paymentOf = new Map(history.transactions.map(row => [row.id, row]));
    const transferNames = getTransferNames(payees, accounts);
    const categoryNames = new Map(
      categories.list.map(({ id, name }) => [id, name]),
    );
    items = findNewPayments({
      groups: categories.grouped,
      today,
      unit: 10 ** format.currency.decimalPlaces,
      transactions: history.transactions,
      olderAccounts: history.olderAccounts,
      outsideGroups: groups,
      sorted,
      dismissed,
    }).flatMap(item => {
      const payment = paymentOf.get(item.transactionId);
      if (
        !payment ||
        (accountIds != null && !accountIds.includes(payment.account))
      ) {
        return [];
      }
      return [
        {
          ...item,
          payeeName:
            item.payeeName || transferNames.get(payment.payee ?? '') || null,
          categoryName: categoryNames.get(item.category) ?? '',
        },
      ];
    });
  }

  return {
    items,
    isBusy,
    problem,
    /** Whether the answer was written. */
    answer: async (item: NewPayment, answer: NewPaymentAnswer) => {
      setIsBusy(true);
      setProblem(null);
      try {
        const result = await send('budget/sort-payment', {
          transactionId: item.transactionId,
          category: item.category,
          answer,
        });
        setProblem(result?.error ?? null);
        return result == null;
      } catch {
        setProblem('unavailable');
        return false;
      } finally {
        setIsBusy(false);
      }
    },
  };
}
