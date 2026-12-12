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
    openingWaiting: false,
    valuationWaiting: false,
    trackingTransfers: 0,
    reconciledValuationDifference: 0,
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
      trackingNote: null,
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

  it('waits for a Starting Balance another device wrote, offering no adjustment', () => {
    expect(
      describeBankBalanceCheck(
        t,
        check({
          budgetBalance: -1299,
          difference: -51299,
          openingWaiting: true,
        }),
        format,
      ),
    ).toMatchObject({
      tone: 'quiet',
      status: 'Waiting for another device',
      detail:
        'Another device set the Starting Balance of this account. The difference of 512.99 goes away when its changes reach this device.',
      adjustment: null,
    });
  });

  it('waits for a market value change another device wrote, offering no adjustment', () => {
    expect(
      describeBankBalanceCheck(
        t,
        check({
          budgetBalance: 1000,
          difference: -937,
          valuationWaiting: true,
        }),
        format,
      ),
    ).toMatchObject({
      tone: 'quiet',
      status: 'Waiting for another device',
      adjustment: null,
    });
  });

  it('explains a transfer into a tracking account and a reconciled month, offering no adjustment', () => {
    const described = describeBankBalanceCheck(
      t,
      check({
        budgetBalance: 60937,
        difference: 10937,
        trackingTransfers: 1,
        reconciledValuationDifference: -63,
      }),
      format,
    );
    expect(described).toMatchObject({
      tone: 'attention',
      status: 'Differs from the bank by 109.37',
      adjustment: null,
    });
    expect(described.trackingNote).toContain(
      '1 transaction here was not written by bank sync',
    );
    expect(described.trackingNote).toContain(
      'Your reconciled months differ from the market value by 0.63.',
    );
  });

  it('offers the adjustment for a card the budget shows owing less than the bank', () => {
    expect(
      describeBankBalanceCheck(
        t,
        check({ bankBalance: -25000, budgetBalance: -1299, difference: 23701 }),
        format,
      ),
    ).toMatchObject({
      status: 'Differs from the bank by 237.01',
      adjustment: -23701,
    });
  });

  it('gives each reason once when several bank accounts feed the account', () => {
    expect(
      describeBankBalanceCheck(
        t,
        check({
          bankBalance: null,
          asOf: null,
          difference: null,
          unavailable: [
            { financialAccountId: 'bank-1', reason: 'balance-unknown' },
            { financialAccountId: 'bank-2', reason: 'currency-mismatch' },
            { financialAccountId: 'bank-3', reason: 'balance-unknown' },
          ],
        }),
        format,
      ).detail,
    ).toBe(
      'The bank did not report a balance at the last sync. The bank reports this account in another currency.',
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
