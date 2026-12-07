import type { AccountBase, Transaction } from 'plaid/legacy';

import type {
  AccountDefinition,
  Currency,
  Json,
  SourceTransaction,
} from '#financial/models';
import { decimalToMoney } from '#financial/money';

// Currency precision is explicit: the provider's currency symbol/code alone is
// insufficient to infer safe units (including unofficial currencies).
export type PlaidAccountInput = Pick<AccountBase, 'name' | 'type'> & {
  balances: Pick<
    AccountBase['balances'],
    'iso_currency_code' | 'unofficial_currency_code'
  >;
};
export function plaidAccount(
  account: PlaidAccountInput,
  currency: Currency,
): AccountDefinition {
  if (
    (account.balances.iso_currency_code ??
      account.balances.unofficial_currency_code) !== currency.code
  ) {
    throw new Error('financial-account-currency-mismatch');
  }
  const type =
    account.type === 'depository'
      ? 'bank'
      : account.type === 'credit'
        ? 'credit_card'
        : account.type === 'loan'
          ? 'loan'
          : account.type === 'investment'
            ? 'investment'
            : 'other';
  return { name: account.name, type, currency };
}
export type PlaidTransactionInput = Pick<
  Transaction,
  | 'transaction_id'
  | 'account_id'
  | 'date'
  | 'datetime'
  | 'amount'
  | 'name'
  | 'merchant_name'
  | 'iso_currency_code'
  | 'unofficial_currency_code'
  | 'pending'
  | 'pending_transaction_id'
>;
// Normalizes one Plaid transaction before its account and batch are known.
export function plaidSourceTransaction(
  transaction: PlaidTransactionInput,
  currency: Currency,
): SourceTransaction {
  const code =
    transaction.iso_currency_code ?? transaction.unofficial_currency_code;
  if (code !== currency.code) {
    throw new Error('financial-account-currency-mismatch');
  }
  // Plaid reports expenses as positive; canonical/Actual cash flows are negative.
  const amount = decimalToMoney(String(transaction.amount), currency);
  amount.minor = (-BigInt(amount.minor)).toString();
  const raw: Json = JSON.parse(JSON.stringify(transaction));
  return {
    externalId: transaction.transaction_id,
    sourceAccountId: transaction.account_id,
    date: transaction.date,
    ...(transaction.datetime ? { bookedAt: transaction.datetime } : {}),
    amount,
    description: transaction.merchant_name ?? transaction.name,
    status: transaction.pending ? 'pending' : 'posted',
    verification: 'verified',
    ...(transaction.pending_transaction_id
      ? { replacesExternalId: transaction.pending_transaction_id }
      : {}),
    raw,
  };
}
