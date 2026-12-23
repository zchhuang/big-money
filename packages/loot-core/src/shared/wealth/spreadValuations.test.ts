import { describe, expect, it } from 'vitest';

import type { PortfolioDailyValue, PortfolioOverview } from '#types/models';

import { cutsWholeMove, spreadValuations } from './spreadValuations';

const TODAY = '2026-12-15';
const SOURCE = 'bank-broker';

function overview(
  values: Array<[date: string, value: number]> | null,
  scale = 2,
): PortfolioOverview {
  const account = {
    accountId: SOURCE,
    currency: { code: 'USD', scale },
  } as PortfolioOverview['accounts'][number];
  const dailyValues: Record<string, PortfolioDailyValue[]> | undefined =
    values === null
      ? undefined
      : {
          [SOURCE]: values.map(([date, value]) => ({
            date,
            minor: String(value),
          })),
        };
  return { accounts: [account], totals: [], dailyValues };
}

const row = (month: string, date: string, amount: number) => ({
  account: 'broker',
  imported_id: `big-money:valuation:${SOURCE}:${month}`,
  date,
  amount,
});

/** A budget with a starting balance of 1,000 and these monthly rows. */
function spread(
  sourceRows: ReturnType<typeof row>[],
  portfolio: PortfolioOverview | null,
  opened = '2026-11-20',
) {
  const starting = { account: 'broker', date: opened, amount: 1000 };
  const totals = [
    starting,
    ...sourceRows.map(({ account, date, amount }) => ({
      account,
      date: date > TODAY ? TODAY : date,
      amount,
    })),
  ];
  return spreadValuations(
    { totals, startingRows: [starting], sourceRows, today: TODAY },
    { portfolio },
  );
}
const amounts = ({ totals }: ReturnType<typeof spread>) =>
  Object.fromEntries(totals.map(({ date, amount }) => [date, amount]));

describe('spreadValuations', () => {
  const rows = [
    row('2026-11', '2026-11-30', 50),
    row('2026-12', '2026-12-14', -20),
  ];

  it("puts each month's market move on the days it was made", () => {
    const result = spread(
      rows,
      overview([
        ['2026-11-20', 1000],
        ['2026-11-24', 1080],
        ['2026-11-30', 1050],
        ['2026-12-10', 1100],
        ['2026-12-14', 1030],
      ]),
    );
    expect(amounts(result)).toEqual({
      '2026-11-20': 1000,
      '2026-11-24': 80,
      '2026-11-30': -30,
      '2026-12-10': 50,
      '2026-12-14': -70,
    });
    expect(result.wholeMoves.size).toBe(0);
  });

  it('follows the row while the budget is behind the server', () => {
    const result = spread(
      rows,
      overview([
        ['2026-11-20', 1000],
        ['2026-11-30', 1050],
        ['2026-12-10', 1100],
        ['2026-12-14', 1030],
        ['2026-12-15', 2000],
      ]),
    );
    expect(amounts(result)).toMatchObject({
      '2026-12-10': 50,
      '2026-12-14': -70,
    });
    expect(amounts(result)).not.toHaveProperty('2026-12-15');
  });

  it("counts a row dated tomorrow, as an evening's can be, today", () => {
    const result = spread(
      [row('2026-12', '2026-12-16', 30)],
      overview([
        ['2026-11-30', 1000],
        ['2026-12-14', 1010],
        ['2026-12-16', 1030],
      ]),
    );
    expect(amounts(result)).toMatchObject({
      '2026-12-14': 10,
      '2026-12-15': 20,
    });
  });

  it.each([
    ['a server that sends no days', overview(null)],
    ['no server', null],
    [
      'a month that was reconciled at another value',
      overview([
        ['2026-11-30', 1050],
        ['2026-12-10', 1100],
        ['2026-12-14', 1031],
      ]),
    ],
    ['a currency not in hundredths', overview([['2026-11-30', 1050]], 0)],
  ])('leaves the month whole after %s', (_, portfolio) => {
    const result = spread(rows.slice(1), portfolio);
    expect(amounts(result)).toMatchObject({ '2026-12-14': -20 });
    expect(result.wholeMoves.get('broker')).toEqual([
      { from: '2026-11-30', to: '2026-12-14' },
    ]);
  });

  it('starts a whole first month at the starting balance', () => {
    const result = spread(rows.slice(1), null, '2026-12-03');
    expect(result.wholeMoves.get('broker')).toEqual([
      { from: '2026-12-03', to: '2026-12-14' },
    ]);
  });
});

describe('cutsWholeMove', () => {
  const moves = [{ from: '2026-11-30', to: '2026-12-14' }];

  it.each([
    ['its last day', '2026-12-13', '2026-12-14', true],
    ['a day inside it', '2026-12-05', '2026-12-06', true],
    ['the week it ends in', '2026-12-08', '2026-12-15', true],
    ['the month, which holds all of it', '2026-11-30', '2026-12-15', false],
    ['a day after it', '2026-12-14', '2026-12-15', false],
    ['the days before it', '2026-11-23', '2026-11-30', false],
    ['a longer time that starts inside it', '2026-12-05', '2027-01-05', false],
  ])('for %s', (_, since, until, isCut) => {
    expect(cutsWholeMove(moves, since, until)).toBe(isCut);
  });
});
