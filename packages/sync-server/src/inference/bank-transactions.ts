// Reads transactions from the financial module, through its own functions, as
// merchants.ts judges them.
import type { createFinancialStore } from '#financial/store';
import { LIVE_TRANSFER_STATUSES } from '#financial/transfers/models';

import { textsIn } from './merchants';
import type { BankTransaction } from './merchants';

type FinancialStore = Pick<
  ReturnType<typeof createFinancialStore>,
  'transactionsById' | 'transferMatches' | 'history'
>;

/** This profile's transactions among `ids`; unknown ones are left out. */
export function readBankTransactions(
  financial: FinancialStore,
  ids: readonly string[],
): BankTransaction[] {
  if (ids.length === 0) return [];
  const transfers = new Set(
    financial
      .transferMatches()
      .filter(match => LIVE_TRANSFER_STATUSES.includes(match.status))
      .flatMap(match => [match.outTransactionId, match.inTransactionId]),
  );
  return financial.transactionsById(ids).map(value => ({
    id: value.id,
    minor: value.amount.minor,
    isRemoved: value.status === 'removed',
    counterparty: value.counterparty,
    description: value.description,
    transferHint: value.transferHint,
    isMatchedTransfer: transfers.has(value.id),
    sourceTexts: [
      value.description,
      ...financial
        .history(value.source, value.externalId)
        .flatMap(observation => textsIn(observation.raw)),
    ],
  }));
}
