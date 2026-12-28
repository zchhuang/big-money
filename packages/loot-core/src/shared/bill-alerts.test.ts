import { describe, expect, it } from 'vitest';

import { findBillsToTell } from './bill-alerts';
import type { PayingAccount, ScheduledMove } from './bill-alerts';

const TODAY = '2026-12-10';

function move(
  scheduleId: string,
  date: string,
  amount: number | null,
  patch: Partial<ScheduledMove> = {},
): ScheduledMove {
  return {
    scheduleId,
    date,
    amount,
    account: 'checking',
    target: null,
    isBill: (amount ?? 0) <= 0,
    ...patch,
  };
}

const checking = (patch: Partial<PayingAccount> = {}): PayingAccount => ({
  isCash: true,
  balance: 100000,
  asOf: TODAY,
  ...patch,
});

function told(
  moves: ScheduledMove[],
  accounts: Record<string, PayingAccount> = { checking: checking() },
  heardOn: string | null = TODAY,
) {
  const { found, unchecked } = findBillsToTell({
    moves,
    accounts: new Map(Object.entries(accounts)),
    heardOn,
    today: TODAY,
  });
  return {
    found: found.map(({ move: { scheduleId, date }, reason, short }) => [
      scheduleId,
      date,
      reason,
      short,
    ]),
    unchecked: unchecked.map(({ scheduleId }) => scheduleId),
  };
}

describe('a low account', () => {
  it('stays quiet while the account covers what is due', () => {
    expect(told([move('rent', '2026-12-12', -100000)])).toEqual({
      found: [],
      unchecked: [],
    });
  });

  it('tells of a bill it does not cover, up to 3 days ahead', () => {
    expect(
      told([
        move('rent', '2026-12-13', -120000),
        move('car', '2026-12-14', -900000),
      ]).found,
    ).toEqual([['rent', '2026-12-13', 'low', 20000]]);
  });

  it('counts what leaves before it, and only bills from that point on', () => {
    expect(
      told([
        move('car', '2026-12-13', -30000),
        move('rent', '2026-12-12', -90000),
        move('power', '2026-12-11', -5000),
      ]).found,
    ).toEqual([['car', '2026-12-13', 'low', 25000]]);
  });

  it('counts pay and transfers that arrive by then, also on the same day', () => {
    const rent = move('rent', '2026-12-12', -120000);
    const pay = move('pay', '2026-12-12', 50000);
    const topUp = move('top-up', '2026-12-11', -50000, {
      account: 'savings',
      target: 'checking',
      isBill: false,
    });
    expect(told([rent, pay]).found).toEqual([]);
    expect(told([rent, topUp]).found).toEqual([]);
    expect(told([rent, { ...pay, date: '2026-12-13' }]).found).toHaveLength(1);
  });

  it('still counts a bill that was due and has not left yet', () => {
    expect(
      told([
        move('rent', '2026-12-08', -90000),
        move('car', '2026-12-12', -30000),
      ]).found,
    ).toEqual([['car', '2026-12-12', 'low', 20000]]);
  });

  it('never calls a card short, nor one whose bill has no amount', () => {
    const bill = move('phone', '2026-12-11', -5000, { account: 'card' });
    expect(
      told([bill], { card: checking({ isCash: false, balance: -80000 }) })
        .found,
    ).toEqual([]);
    expect(told([move('water', '2026-12-11', null)]).found).toEqual([]);
  });

  it('says it cannot tell from an old balance, or none', () => {
    const rent = [move('rent', '2026-12-12', -120000)];
    for (const patch of [
      { asOf: '2026-12-06' },
      { asOf: null },
      { balance: null },
    ]) {
      expect(told(rent, { checking: checking(patch) })).toEqual({
        found: [],
        unchecked: ['rent'],
      });
    }
    expect(
      told(rent, { checking: checking({ asOf: '2026-12-07' }) }).found,
    ).toHaveLength(1);
  });
});

describe('an overdue bill', () => {
  it('waits 3 days for the payment to show up', () => {
    expect(told([move('gym', '2026-12-07', -4000)]).found).toEqual([]);
    expect(told([move('gym', '2026-12-06', -4000)]).found).toEqual([
      ['gym', '2026-12-06', 'overdue', null],
    ]);
  });

  it('is one for a schedule, the oldest date', () => {
    expect(
      told([move('gym', '2026-12-01', -4000), move('gym', '2026-11-01', -4000)])
        .found,
    ).toEqual([['gym', '2026-11-01', 'overdue', null]]);
  });

  it('is not told of until the bank had the time to show the payment', () => {
    const gym = [move('gym', '2026-12-05', -4000)];
    expect(told(gym, { checking: checking({ asOf: '2026-12-08' }) })).toEqual({
      found: [],
      unchecked: ['gym'],
    });
    expect(
      told(gym, { checking: checking({ asOf: '2026-12-09' }) }).found,
    ).toHaveLength(1);
  });

  it('goes by the bank heard from last when it names no account', () => {
    const gym = [move('gym', '2026-12-05', -4000, { account: null })];
    expect(told(gym, {}, null).unchecked).toEqual(['gym']);
    expect(told(gym, {}, '2026-12-08').unchecked).toEqual(['gym']);
    expect(told(gym, {}, TODAY).found).toHaveLength(1);
  });

  it('leaves out money that did not arrive', () => {
    expect(told([move('pay', '2026-12-01', 50000)]).found).toEqual([]);
  });
});
