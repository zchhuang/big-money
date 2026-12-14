import type { BankBalanceCheck } from '@actual-app/core/server/financial-sync/models';
import type { TFunction } from 'i18next';

export type BankBalanceTone = 'ok' | 'attention' | 'quiet';

export type BankBalanceDescription = {
  tone: BankBalanceTone;
  status: string;
  detail: string;
  /**
   * The amount an adjustment adds to bring the account to the bank's
   * balance; null when none is offered.
   */
  adjustment: number | null;
  /** Why the Starting Balance moves on its own; null when it does not. */
  openingNote: string | null;
  /**
   * An investment account's tracking account (W5.1): rows that count money
   * twice, or reconciled months away from the market value; null when
   * neither.
   */
  trackingNote: string | null;
};

type Formatters = {
  /** An amount, signed, in the budget's currency. */
  amount: (value: number) => string;
  /** The bank balance's as-of time. */
  date: (iso: string) => string;
};

function unavailableDetail(
  t: TFunction,
  reason: BankBalanceCheck['unavailable'][number]['reason'] | undefined,
) {
  switch (reason) {
    case 'currency-mismatch':
      return t('The bank reports this account in another currency.');
    case 'amount-not-representable':
      return t('The bank reported a balance with more than two decimals.');
    case 'not-a-cash-account':
      return t('Investment accounts are not compared with the bank yet.');
    case 'on-budget':
      return t(
        'This is an investment account on budget, so its value is left out. Map it to an off-budget account in Connections.',
      );
    case 'value-incomplete':
      return t(
        'A holding in this investment account has no price yet, so its market value is not known.',
      );
    default:
      return t('The bank did not report a balance at the last sync.');
  }
}

/** What the account page says about the account against its bank. */
export function describeBankBalanceCheck(
  t: TFunction,
  check: BankBalanceCheck,
  format: Formatters,
): BankBalanceDescription {
  const openingNote = check.openingFollows
    ? t(
        'The Starting Balance follows the bank until you reconcile this account. A change you make to it by hand is put back at the next bank sync. Reconciling while a posted transaction is still on its way to the budget keeps that amount in the Starting Balance.',
      )
    : null;
  const trackingNote =
    [
      check.trackingTransfers > 0
        ? t(
            '{{count}} transactions here were not written by bank sync, such as a transfer from checking. The market value already counts money moved into this account, so they count it twice. In checking, categorize the transfer as a transfer to an off-budget account without a matching transaction here, or delete these transactions.',
            {
              count: check.trackingTransfers,
              defaultValue_one:
                '{{count}} transaction here was not written by bank sync, such as a transfer from checking. The market value already counts money moved into this account, so it is counted twice. In checking, categorize the transfer as a transfer to an off-budget account without a matching transaction here, or delete this transaction.',
            },
          )
        : null,
      check.reconciledValuationDifference !== 0
        ? t(
            'Bank sync does not change a month you reconciled. Your reconciled months differ from the market value by {{difference}}.',
            {
              difference: format.amount(
                Math.abs(check.reconciledValuationDifference),
              ),
            },
          )
        : null,
    ]
      .filter(note => note !== null)
      .join(' ') || null;
  const pending =
    check.pending !== 0
      ? ' ' +
        t('{{amount}} pending is not counted.', {
          amount: format.amount(check.pending),
        })
      : '';

  if (check.bankBalance === null || check.difference === null) {
    return {
      tone: 'quiet',
      status: t('Bank balance not available'),
      // Several bank accounts can feed one account; each reason once.
      detail:
        check.unavailable.length === 0
          ? unavailableDetail(t, undefined)
          : [
              ...new Set(
                check.unavailable.map(({ reason }) =>
                  unavailableDetail(t, reason),
                ),
              ),
            ].join(' '),
      adjustment: null,
      openingNote,
      trackingNote,
    };
  }
  const asOf = check.asOf ? format.date(check.asOf) : null;
  const bank = format.amount(check.bankBalance);
  if (check.difference === 0) {
    return {
      tone: 'ok',
      status: t('Matches the bank'),
      detail:
        (asOf
          ? t('Bank balance {{bank}} as of {{asOf}}.', { bank, asOf })
          : t('Bank balance {{bank}}.', { bank })) + pending,
      adjustment: null,
      openingNote,
      trackingNote,
    };
  }
  const budget = format.amount(check.budgetBalance);
  if (check.openingWaiting) {
    return {
      tone: 'quiet',
      status: t('Waiting for another device'),
      detail: t(
        'Another device set the Starting Balance of this account. The difference of {{difference}} goes away when its changes reach this device.',
        { difference: format.amount(Math.abs(check.difference)) },
      ),
      adjustment: null,
      openingNote,
      trackingNote,
    };
  }
  if (check.valuationWaiting) {
    return {
      tone: 'quiet',
      status: t('Waiting for another device'),
      detail: t(
        'A market value change for this account is on its way from another device, or is here twice. The difference of {{difference}} goes away when it arrives, or when you delete the extra copy.',
        { difference: format.amount(Math.abs(check.difference)) },
      ),
      adjustment: null,
      openingNote,
      trackingNote,
    };
  }
  return {
    tone: 'attention',
    status: t('Differs from the bank by {{difference}}', {
      difference: format.amount(Math.abs(check.difference)),
    }),
    detail:
      (asOf
        ? t('{{budget}} here, {{bank}} at the bank as of {{asOf}}.', {
            budget,
            bank,
            asOf,
          })
        : t('{{budget}} here, {{bank}} at the bank.', { budget, bank })) +
      (check.openingFollows
        ? ' ' +
          t(
            'The difference is in transactions here that the bank does not have.',
          )
        : '') +
      pending,
    // A following Starting Balance already holds the bank's figure; an
    // adjustment on top would be counted twice once it moves again.
    // So would one in a tracking account: the market value is the
    // account's balance, and the note says where the difference is from.
    adjustment:
      check.openingFollows || trackingNote !== null ? null : -check.difference,
    openingNote,
    trackingNote,
  };
}
