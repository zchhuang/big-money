import { useTranslation } from 'react-i18next';

// The columns of the plain table, in their order.
export const TRANSACTION_TABLE_COLUMN_IDS = [
  'date',
  'account',
  'payee',
  'notes',
  'group',
  'category',
  'payment',
  'deposit',
  'balance',
  'cleared',
] as const;

// The columns of an account page's table, in their default order. It has day
// headings, so the date is optional, and one amount with its sign.
const ACCOUNT_COLUMN_IDS = [
  'date',
  'payee',
  'notes',
  'group',
  'category',
  'account',
  'amount',
  'balance',
  'cleared',
] as const;

export type TransactionTableColumnId =
  | (typeof TRANSACTION_TABLE_COLUMN_IDS)[number]
  | (typeof ACCOUNT_COLUMN_IDS)[number];

export type TransactionTableColumn = {
  id: TransactionTableColumnId;
  hidden: boolean;
};

// The amount can be moved but never hidden.
export function isTransactionTableColumnLocked(
  id: TransactionTableColumnId,
): boolean {
  return id === 'amount';
}

/** The columns that a new transaction is entered in, for a table's columns. */
export function getEntryColumns(
  columns: readonly TransactionTableColumnId[],
): TransactionTableColumnId[] {
  const entry = columns.flatMap((id): TransactionTableColumnId[] =>
    id === 'amount' ? ['payment', 'deposit'] : [id],
  );
  return entry.includes('date') ? entry : ['date', ...entry];
}

// Display-only columns render plain values with no editing, so they are
// excluded from keyboard-focusable fields.
export function isTransactionTableColumnDisplayOnly(
  id: TransactionTableColumnId,
): boolean {
  return id === 'balance' || id === 'group';
}

// Child (split) transactions render the date/account cells as blank
// placeholders, so those columns can't be focused or edited in child rows.
export function isTransactionTableColumnAvailableInChildRows(
  id: TransactionTableColumnId,
): boolean {
  return id !== 'date' && id !== 'account';
}

// User-facing column names, shared by the column manager modal and the
// table header.
export function useTransactionTableColumnLabels(): Record<
  TransactionTableColumnId,
  string
> {
  const { t } = useTranslation();

  return {
    date: t('Date'),
    account: t('Account'),
    payee: t('Payee'),
    notes: t('Notes'),
    group: t('Category group'),
    category: t('Category'),
    payment: t('Payment'),
    deposit: t('Deposit'),
    amount: t('Amount'),
    balance: t('Running balance'),
    cleared: t('Cleared'),
  };
}

function isColumnHiddenByDefault(id: TransactionTableColumnId): boolean {
  // The day headings say the date, until the table is sorted by something else
  return id === 'date' || id === 'balance' || id === 'group';
}

export function getDefaultTransactionTableColumns(): TransactionTableColumn[] {
  return ACCOUNT_COLUMN_IDS.map(id => ({
    id,
    hidden: isColumnHiddenByDefault(id),
  }));
}

function isKnownColumnId(id: unknown): id is TransactionTableColumnId {
  return (
    typeof id === 'string' &&
    (ACCOUNT_COLUMN_IDS as readonly string[]).includes(id)
  );
}

/**
 * A layout saved while the table had a payment and a deposit column, as one
 * with an amount where the first of them was. The date could not be hidden
 * then, so having it says nothing about wanting it next to the day headings.
 */
function withOneAmount(entries: unknown[]): unknown[] {
  const idOf = (entry: unknown) =>
    entry && typeof entry === 'object' && 'id' in entry ? entry.id : undefined;
  const isOldAmount = (entry: unknown) =>
    idOf(entry) === 'payment' || idOf(entry) === 'deposit';
  const first = entries.findIndex(isOldAmount);
  if (first === -1) return entries;
  return entries.flatMap((entry, index) => {
    if (index === first) return [{ id: 'amount', hidden: false }];
    if (idOf(entry) === 'date') return [{ id: 'date', hidden: true }];
    return isOldAmount(entry) ? [] : [entry];
  });
}

/**
 * Parse the serialized column configuration from the synced pref. Invalid or
 * unknown entries are dropped, and any columns missing from the saved value
 * (e.g. because they were added in a later version, or were not available in
 * the view when it was saved) are inserted at their default position.
 */
export function parseTransactionTableColumns(
  raw: string | undefined,
): TransactionTableColumn[] {
  let saved: TransactionTableColumn[] = [];

  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const entries = withOneAmount(parsed);
        for (const entry of entries) {
          if (
            entry &&
            typeof entry === 'object' &&
            'id' in entry &&
            isKnownColumnId(entry.id) &&
            !saved.some(c => c.id === entry.id)
          ) {
            const hidden =
              'hidden' in entry &&
              entry.hidden === true &&
              !isTransactionTableColumnLocked(entry.id);
            saved.push({ id: entry.id, hidden });
          }
        }
      }
    } catch {
      // Malformed pref value; fall back to the defaults
      saved = [];
    }
  }

  // Insert any missing columns at their default relative position
  for (const id of ACCOUNT_COLUMN_IDS) {
    if (saved.some(c => c.id === id)) {
      continue;
    }
    const defaultIdx = ACCOUNT_COLUMN_IDS.indexOf(id);
    const insertAt = saved.findIndex(
      c => ACCOUNT_COLUMN_IDS.findIndex(known => known === c.id) > defaultIdx,
    );
    const column = { id, hidden: isColumnHiddenByDefault(id) };
    if (insertAt === -1) {
      saved.push(column);
    } else {
      saved.splice(insertAt, 0, column);
    }
  }

  return saved;
}
