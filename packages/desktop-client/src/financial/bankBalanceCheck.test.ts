import type { BankBalanceCheck } from '@actual-app/core/server/financial-sync/models';
import { t } from 'i18next';

import { describeBankBalanceCheck } from './bankBalanceCheck';

const format = {
  amount: (value: number) => (value / 100).toFixed(2),
  date: (iso: string) => iso.slice(0, 10),
};

function check(patch: Partial<BankBalanceCheck> = {}): BankBalanceCheck {
  return {
    account: 'checking',
    bankBalance: 50000,
    asOf: '2026-11-12T10:00:00.000Z',
    unavailable: [],
    budgetBalance: 50000,
    pending: 0,
    difference: 0,
    openingFollows: false,
    ...patch,
  };
}

describe('describeBankBalanceCheck', () => {
  it('reports a match with the bank balance and its date', () => {
    expect(describeBankBalanceCheck(t, check(), format)).toEqual({
      tone: 'ok',
      status: 'Matches the bank',
      detail: 'Bank balance 500.00 as of 2026-11-12.',
      adjustment: null,
      openingNote: null,
    });
  });

  it('offers the adjustment that brings an account with its own starting balance to the bank', () => {
    const described = describeBankBalanceCheck(
      t,
      check({ budgetBalance: 48000, difference: -2000, pending: -500 }),
      format,
    );
    expect(described).toMatchObject({
      tone: 'attention',
      status: 'Differs from the bank by 20.00',
      detail:
        '480.00 here, 500.00 at the bank as of 2026-11-12. -5.00 pending is not counted.',
      adjustment: 2000,
    });
  });

  it('offers no adjustment while the Starting Balance follows the bank, and says why it moves', () => {
    const described = describeBankBalanceCheck(
      t,
      check({ budgetBalance: 51000, difference: 1000, openingFollows: true }),
      format,
    );
    expect(described.adjustment).toBeNull();
    expect(described.detail).toContain(
      'The difference is in transactions here that the bank does not have.',
    );
    expect(described.openingNote).toContain(
      'A change you make to it by hand is put back at the next bank sync.',
    );
    expect(described.openingNote).toContain(
      'Reconciling while a posted transaction is still on its way',
    );
  });

  it('says why the bank balance is not available', () => {
    expect(
      describeBankBalanceCheck(
        t,
        check({
          bankBalance: null,
          asOf: null,
          difference: null,
          unavailable: [
            { financialAccountId: 'bank-1', reason: 'currency-mismatch' },
          ],
        }),
        format,
      ),
    ).toMatchObject({
      tone: 'quiet',
      status: 'Bank balance not available',
      detail: 'The bank reports this account in another currency.',
      adjustment: null,
    });
  });
});
