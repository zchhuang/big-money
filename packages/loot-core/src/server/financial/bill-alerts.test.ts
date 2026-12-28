import { v4 as uuidv4 } from 'uuid';

import * as asyncStorage from '#platform/server/asyncStorage';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { handlers } from '#server/main';
import { runHandler } from '#server/mutators';
import * as requests from '#server/post';
import { loadPrefs, savePrefs } from '#server/prefs';
import { app as schedulesApp } from '#server/schedules/app';
import * as sheet from '#server/sheet';
import { loadRules } from '#server/transactions/transaction-rules';
import type { BillAlertReport } from '#types/models';

import { readBillAlerts } from './bill-alerts';

// A real budget and its schedules; only the requests to the server are stood
// in. The tests' own day is 2017-01-01.
const TODAY = '2017-01-01';
/** Enough days on for what was due on the 2nd to be overdue. */
const LATER = '2017-01-10';
let checking: string;
let card: string;
/** What the server says of the bank accounts, and what it is sent. */
let served: object[] | 'down';
let isOn: boolean;
let posted: BillAlertReport[];

beforeEach(async () => {
  await global.emptyDatabase()();
  await sheet.loadSpreadsheet(db);
  await loadMappings();
  await loadRules();
  schedulesApp.startServices();
  await loadPrefs();
  await savePrefs({ cloudFileId: 'budget-file' });
  vi.mocked(asyncStorage.getItem).mockResolvedValue('test-token');
  served = [];
  isOn = true;
  posted = [];
  vi.spyOn(requests, 'getJSON').mockImplementation(async url => {
    if (String(url).endsWith('/alerts/settings')) {
      return { profile: { 'bill.attention': { enabled: isOn } } };
    }
    return [];
  });
  vi.spyOn(requests, 'post').mockImplementation(async (url, body) => {
    if (String(url).endsWith('/alerts/bills')) {
      posted.push(body as BillAlertReport);
      return { raised: 0 };
    }
    if (String(url).endsWith('/accounts')) {
      if (served === 'down') throw new Error('offline');
      return served;
    }
    return [];
  });
  checking = await addAccount('Fixture Checking', 50000);
  card = await addAccount('Fixture Card', -20000);
});
afterEach(async () => {
  await schedulesApp.stopServices();
  vi.restoreAllMocks();
});

async function addAccount(name: string, balance: number) {
  const id: string = await runHandler(handlers['account-create'], {
    name,
    balance: 0,
    offBudget: false,
  });
  await runHandler(handlers['transactions-batch-update'], {
    added: [
      {
        id: uuidv4(),
        account: id,
        amount: balance,
        date: '2016-11-01',
        starting_balance_flag: true,
      },
    ],
  });
  return id;
}

async function schedule(
  name: string,
  start: string,
  amount: number,
  conditions: object[] = [],
): Promise<string> {
  return runHandler(handlers['schedule/create'], {
    schedule: { name },
    conditions: [
      { field: 'account', op: 'is', value: checking },
      { field: 'amount', op: 'is', value: amount },
      {
        field: 'date',
        op: 'isapprox',
        value: { start, frequency: 'monthly', patterns: [] },
      },
      ...conditions,
    ],
  } as never);
}

/** The bank fills this account; the budget last heard from it on `asOf`. */
async function link(account: string, asOf: string | null) {
  served = [
    {
      id: 'bank-1',
      type: 'bank',
      actualAccountId: account,
      connections: [],
      collections: [],
    },
  ];
  await runHandler(handlers['preferences/save'], {
    id: `bank-balance-${account}` as never,
    value: JSON.stringify({ bankBalance: 50000, asOf, unavailable: [] }),
  });
}

describe('readBillAlerts', () => {
  it('tells of the bill the account cannot cover, with its figures', async () => {
    await schedule('Fixture Power', '2017-01-02', -10000);
    const rent = await schedule('Fixture Rent', '2017-01-03', -120000);
    await schedule('Fixture Later', '2017-01-20', -900000);
    expect(await readBillAlerts(TODAY)).toEqual({
      today: TODAY,
      currency: { code: 'USD', scale: 2 },
      bills: [
        {
          scheduleId: rent,
          date: '2017-01-03',
          name: 'Fixture Rent',
          reason: 'low',
          amount: 120000,
          isAbout: false,
          accountName: 'Fixture Checking',
          short: 80000,
        },
      ],
      unchecked: [],
    });
  });

  it('tells of an overdue bill until its payment is linked', async () => {
    const gym = await schedule('Fixture Gym', '2017-01-02', -3000);
    expect((await readBillAlerts(LATER)).bills).toMatchObject([
      { scheduleId: gym, date: '2017-01-02', reason: 'overdue', short: null },
    ]);
    await runHandler(handlers['transactions-batch-update'], {
      added: [
        {
          id: uuidv4(),
          account: checking,
          amount: -3000,
          date: '2017-01-04',
          schedule: gym,
        },
      ],
    });
    expect((await readBillAlerts(LATER)).bills).toEqual([]);
  });

  it('counts a card payment as a bill, and other transfers not', async () => {
    const savings = await addAccount('Fixture Savings', 100000);
    const to = async (account: string) => {
      const payee = await db.first<{ id: string }>(
        'SELECT id FROM payees WHERE transfer_acct = ?',
        [account],
      );
      return [{ field: 'payee', op: 'is', value: payee!.id }];
    };
    await schedule('Fixture Saving', '2017-01-02', -5000, await to(savings));
    const pay = await schedule('', '2017-01-02', -20000, await to(card));
    expect((await readBillAlerts(LATER)).bills).toMatchObject([
      { scheduleId: pay, name: 'Fixture Card', reason: 'overdue' },
    ]);
  });

  it('waits for the bank to be heard from before it calls a bill overdue', async () => {
    const gym = await schedule('Fixture Gym', '2017-01-02', -3000);
    const waiting = { bills: [], unchecked: [{ scheduleId: gym }] };
    await link(checking, '2017-01-04T12:00:00Z');
    expect(await readBillAlerts(LATER)).toMatchObject(waiting);
    await link(checking, '2017-01-09T12:00:00Z');
    expect((await readBillAlerts(LATER)).bills).toMatchObject([
      { scheduleId: gym, reason: 'overdue' },
    ]);
    // Nor when the server cannot say whether a bank fills the account.
    served = 'down';
    expect(await readBillAlerts(LATER)).toMatchObject(waiting);
  });
});

describe('alerts-bills-report', () => {
  const report = () => runHandler(handlers['alerts-bills-report']);

  it('reports when something changed, and nothing while they are off', async () => {
    isOn = false;
    expect(await report()).toEqual({ sent: false });
    expect(posted).toEqual([]);

    isOn = true;
    expect(await report()).toEqual({ sent: true });
    expect(await report()).toEqual({ sent: false });
    await schedule('Fixture Rent', '2017-01-03', -120000);
    expect(await report()).toEqual({ sent: true });
    expect(posted.map(({ bills }) => bills.map(({ name }) => name))).toEqual([
      [],
      ['Fixture Rent'],
    ]);
  });
});
