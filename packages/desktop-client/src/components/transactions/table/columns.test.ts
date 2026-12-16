import { getEntryColumns, parseTransactionTableColumns } from './columns';

const shown = (raw?: string) =>
  parseTransactionTableColumns(raw)
    .filter(column => !column.hidden)
    .map(column => column.id);

describe('parseTransactionTableColumns', () => {
  it('leaves the date to the day headings unless it is asked for', () => {
    expect(shown()).toEqual([
      'payee',
      'notes',
      'category',
      'account',
      'amount',
      'cleared',
    ]);
    expect(
      shown(
        JSON.stringify([{ id: 'date' }, { id: 'amount' }, { id: 'payee' }]),
      ),
    ).toEqual(expect.arrayContaining(['date']));
  });

  it('turns a layout with payment and deposit into one with an amount', () => {
    const saved = [
      { id: 'date', hidden: false },
      { id: 'category', hidden: false },
      { id: 'deposit', hidden: false },
      { id: 'payee', hidden: false },
      { id: 'payment', hidden: true },
      { id: 'notes', hidden: true },
      { id: 'account', hidden: false },
      { id: 'balance', hidden: false },
      { id: 'cleared', hidden: true },
    ];
    expect(shown(JSON.stringify(saved))).toEqual([
      'category',
      'amount',
      'payee',
      'account',
      'balance',
    ]);
  });

  it('never hides the amount, and ignores what it does not know', () => {
    const saved = [{ id: 'amount', hidden: true }, { id: 'nonsense' }, null];
    expect(shown(JSON.stringify(saved))).toContain('amount');
    expect(shown('not json')).toEqual(shown());
  });
});

describe('getEntryColumns', () => {
  it('enters a date, and an amount as a payment or a deposit', () => {
    expect(getEntryColumns(['payee', 'amount', 'cleared'])).toEqual([
      'date',
      'payee',
      'payment',
      'deposit',
      'cleared',
    ]);
    expect(getEntryColumns(['payee', 'date'])).toEqual(['payee', 'date']);
  });
});
