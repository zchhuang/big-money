import type {
  FinancialAccount,
  FinancialTransaction,
  StoredFinancialTransaction,
} from '#financial/models';

import type { TransferMatch } from './models';
import { transferPlan } from './projection';

function account(id: string, type: FinancialAccount['type']): FinancialAccount {
  return {
    id,
    name: id,
    type,
    currency: { code: 'USD', scale: 2 },
    actualFileId: 'file',
    actualAccountId: `actual-${id}`,
    importStartDate: null,
    connections: [],
  };
}
const accounts = new Map([
  ['card', account('card', 'credit_card')],
  ['venmo', account('venmo', 'wallet')],
]);
function row(
  id: string,
  accountId: string,
  minor: string,
  verification: FinancialTransaction['verification'],
): StoredFinancialTransaction {
  return {
    value: {
      id,
      externalId: id,
      accountId,
      sourceAccountId: `src-${accountId}`,
      version: 1,
      observedAt: '2026-11-20T00:00:00.000Z',
      date: '2026-11-16',
      amount: { code: 'USD', scale: 2, minor },
      description: 'Fixture activity',
      status: 'posted',
      verification,
      source: { provider: 'fixture', connectionId: 'conn' },
      settlement: 'posted',
    },
    actualTransactionId: null,
    removalAcknowledged: false,
    removalExcluded: false,
  };
}

describe('transferPlan for a linked card funding match', () => {
  // The fee on record is 1.20; the charge has since been amended. Detection
  // refreshes the record on the next sync, but the plan never mixes a new
  // charge with an old fee.
  it.each([
    [
      'a fee within the bound',
      '-4110',
      [
        ['funding', 4110],
        ['fee', -110],
      ],
    ],
    ['a fee over the bound', '-4500', []],
  ])('derives the fee from the rows, with %s', (_name, charge, expected) => {
    const entries = [
      row('charge', 'card', charge, 'verified'),
      row('leg', 'venmo', '4000', 'unverified'),
    ];
    const match: TransferMatch = {
      id: 'match-1',
      outTransactionId: 'charge',
      inTransactionId: 'leg',
      status: 'linked',
      decidedBy: 'user',
      revision: 2,
      evidence: {
        amount: { code: 'USD', scale: 2, minor: '-4120' },
        dateGapDays: 0,
        signals: ['account-name'],
        unique: true,
        funding: {
          kind: 'card',
          fee: { code: 'USD', scale: 2, minor: '120' },
        },
      },
    };
    const upserts = [
      {
        canonicalId: 'charge',
        actualTransactionId: null,
        transaction: {
          account: 'actual-card',
          date: '2026-11-16',
          amount: Number(charge),
          imported_id: 'big-money:charge',
          imported_payee: 'VENMO',
          pending: false,
        },
      },
    ];
    const plan = transferPlan(
      { upserts },
      [match],
      new Map(),
      entries,
      accounts,
    );
    expect(plan.walletRows.map(w => [w.kind, w.transaction.amount])).toEqual(
      expected,
    );
    expect(plan.transfers).toHaveLength(expected.length ? 1 : 0);
  });
});
