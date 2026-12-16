import { describe, expect, it } from 'vitest';

import { getKindChoices, getScheduleKind } from './schedule-kind';

const accounts = {
  transferAccounts: new Map([
    ['to-savings', 'savings'],
    ['to-loan', 'car-loan'],
  ]),
  loanAccounts: new Set(['car-loan']),
};

const bill = { _payee: 'landlord', _amount: -1000 };

describe('the kind of a schedule', () => {
  it.each([
    ['nothing until the owner says', bill, null],
    [
      'what the owner says',
      { ...bill, kind: 'subscription' as const },
      'subscription owner',
    ],
    [
      'income, whatever was stored',
      { ...bill, _amount: 1000, kind: 'bill' as const },
      'income data',
    ],
    [
      'income from a range above zero',
      { ...bill, _amount: { num1: 500, num2: 900 } },
      'income data',
    ],
    ['nothing for an unknown amount', { ...bill, _amount: null }, null],
    [
      "a transfer to the owner's account",
      { ...bill, _payee: 'to-savings' },
      'transfer data',
    ],
    [
      'a transfer that arrives',
      { _payee: 'to-loan', _amount: 1000 },
      'transfer data',
    ],
    [
      'a guess for what goes to a loan',
      { ...bill, _payee: 'to-loan' },
      'loan guess',
    ],
    [
      'the owner over the guess',
      { ...bill, _payee: 'to-loan', kind: 'transfer' as const },
      'transfer owner',
    ],
    [
      'a loan the owner pays another way',
      { ...bill, _payee: 'to-savings', kind: 'loan' as const },
      'loan owner',
    ],
    [
      'not a kind the payee rules out',
      { ...bill, _payee: 'to-savings', kind: 'bill' as const },
      'transfer data',
    ],
    [
      'not "transfer" for a payee elsewhere',
      { ...bill, kind: 'transfer' as const },
      null,
    ],
  ])('is %s', (_name, schedule, expected) => {
    const kind = getScheduleKind(schedule, accounts);
    expect(kind && `${kind.kind} ${kind.source}`).toBe(expected);
  });

  it("is not the owner's to set for income", () => {
    expect(getKindChoices({ ...bill, _amount: 1000 }, accounts)).toEqual([]);
  });
});
