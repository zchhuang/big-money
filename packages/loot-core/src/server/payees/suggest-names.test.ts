import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { runHandler } from '#server/mutators';
import { app } from '#server/payees/app';
import {
  loadRules,
  resetState,
  updatePayeeRenameRule,
} from '#server/transactions/transaction-rules';
import { undo } from '#server/undo';
import type { AiNames } from '#types/models';

import { suggestPayeeNames } from './suggest-names';

type Answers = AiNames['answers'];

beforeEach(async () => {
  await global.emptyDatabase()();
  resetState();
  await loadMappings();
  await loadRules();
  await db.insertAccount({ id: 'account', name: 'Card' });
});

/** A payee that goes by the bank's wording, with one transaction. */
async function bankPayee(
  name: string,
  { bankName = name, bankId = name, date = '2026-12-01' } = {},
) {
  const existing = await db.getPayeeByName(name);
  const payee = existing?.id ?? (await db.insertPayee({ name }));
  await db.insertTransaction({
    account: 'account',
    amount: -500,
    date,
    payee,
    imported_payee: bankName,
    imported_id: `big-money:${bankId}`,
  });
  return payee;
}

/** The server: answers what it is asked about, and notes what that was. */
function server(answers: Answers, stopped: AiNames['stopped'] = null) {
  const asked: string[][] = [];
  return {
    asked,
    ask: async (ids: string[]) => {
      asked.push(ids);
      return {
        data: {
          answers: Object.fromEntries(
            ids.flatMap(id => (answers[id] ? [[id, answers[id]]] : [])),
          ),
          stopped,
          provenance: null,
        },
      };
    },
  };
}
const says = (value: string) => ({ kind: 'answer' as const, value });

async function liveNames() {
  return (await db.getPayees())
    .filter(payee => payee.transfer_acct == null)
    .map(payee => payee.name)
    .sort();
}

describe('suggestPayeeNames', () => {
  it('puts payees of one business together, with what the bank calls them', async () => {
    const first = await bankPayee('Blue Btl', {
      bankName: 'SQ *BLUE BTL 0423',
      bankId: 'blue',
    });
    const second = await bankPayee('BLUEBOTTLE OAK');
    const unknown = await bankPayee('PNFIFF');
    const person = await bankPayee('JANE FIXTURE');
    await bankPayee('Kroger');
    const { ask } = server({
      blue: says('Blue Bottle Coffee'),
      'BLUEBOTTLE OAK': says('Blue Bottle Coffee'),
      PNFIFF: { kind: 'abstained' },
      'JANE FIXTURE': { kind: 'skipped' },
      Kroger: says('Kroger'),
    });

    const result = await suggestPayeeNames(ask);
    // Not Kroger: the AI says it is called right already.
    expect(result.left).toHaveLength(2);
    expect(result).toMatchObject({
      left: expect.arrayContaining([
        { id: unknown, why: 'unsure' },
        { id: person, why: 'withheld' },
      ]),
      stopped: null,
    });
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0].name).toBe('Blue Bottle Coffee');
    expect(result.suggestions[0].payees).toHaveLength(2);
    expect(result.suggestions[0].payees).toEqual(
      expect.arrayContaining([
        { id: first, name: 'Blue Btl', bankNames: ['SQ *BLUE BTL 0423'] },
        { id: second, name: 'BLUEBOTTLE OAK', bankNames: ['BLUEBOTTLE OAK'] },
      ]),
    );
  });

  it('asks once per payee, and never about one the owner named', async () => {
    await bankPayee('SHOP', { bankId: 'old', date: '2026-11-01' });
    await bankPayee('SHOP', { bankId: 'new', date: '2026-12-01' });
    await bankPayee('FEE ROW', { bankId: 'record:fee' });
    const named = await bankPayee('My Cafe', { bankName: 'CAFE 12' });
    await updatePayeeRenameRule(['CAFE 12'], named);
    const dismissed = await bankPayee('KEEP ME');
    await db.insert('preferences', {
      id: `dismissed-payee-name:${dismissed}`,
      value: 'true',
    });
    // Chosen by hand for a transaction: not what the bank calls it.
    await bankPayee('Landlord', { bankName: 'CHECK 1023' });

    const { ask, asked } = server({});
    await suggestPayeeNames(ask);
    expect(asked).toEqual([['new']]);
  });

  it('leaves who can be anyone out of names no one looks at, and says why', async () => {
    const check = await bankPayee('CHECK 1023', { bankId: 'check' });
    const person = await bankPayee('Zelle Jane Fixture', { bankId: 'zelle' });
    const shop = await bankPayee('SHOP', { bankId: 'shop' });
    const file = await bankPayee('FROM A FILE');
    db.runQuery(
      'UPDATE transactions SET financial_id = ? WHERE financial_id = ?',
      ['file-1', 'big-money:FROM A FILE'],
    );
    const dismissed = await bankPayee('KEEP ME');
    await db.insert('preferences', {
      id: `dismissed-payee-name:${dismissed}`,
      value: 'true',
    });

    const stopped = { reason: 'rate-limited', problem: 'daily-cap' };
    const { ask, asked } = server({}, stopped);
    const { left } = await suggestPayeeNames(ask, { isUnseen: true });
    expect(asked).toEqual([['shop']]);
    expect(new Map(left.map(({ id, why }) => [id, why]))).toEqual(
      new Map([
        [check, 'names-anyone'],
        [person, 'names-anyone'],
        [shop, 'stopped'],
        [file, 'not-bank'],
        [dismissed, 'dismissed'],
      ]),
    );

    // On screen first, they can be given a name.
    const seen = server({});
    await suggestPayeeNames(seen.ask);
    expect(seen.asked[0].sort()).toEqual(['check', 'shop', 'zelle']);
  });

  it('stops where the server stopped, and keeps what it has', async () => {
    for (let i = 0; i < 101; i++) {
      await bankPayee(
        `Shop ${String.fromCharCode(65 + (i % 26))}${'x'.repeat(i)}`,
        {
          bankId: `id-${i}`,
        },
      );
    }
    const stopped = { reason: 'rate-limited', problem: 'daily-cap' };
    const { ask, asked } = server({}, stopped);
    expect((await suggestPayeeNames(ask)).stopped).toEqual(stopped);
    expect(asked.map(ids => ids.length)).toEqual([100]);

    const all = server({});
    await suggestPayeeNames(all.ask);
    expect(all.asked.map(ids => ids.length)).toEqual([100, 1]);
  });

  it('says why when the server cannot be asked', async () => {
    const result = await suggestPayeeNames(async () => ({
      error: 'no-server',
    }));
    expect(result.stopped).toEqual({
      reason: 'no-server',
      problem: 'no-server',
    });
  });
});

describe('payees-apply-names', () => {
  const apply = (names: Array<{ name: string; payeeIds: string[] }>) =>
    runHandler(app.handlers['payees-apply-names'], { names });

  it('makes one payee of several, all in one undo', async () => {
    const first = await bankPayee('BLUE BTL');
    const second = await bankPayee('BLUEBOTTLE OAK');
    const market = await bankPayee('WHOLEFDS MKT');
    expect(
      await apply([
        { name: ' Blue Bottle Coffee ', payeeIds: [first, second] },
        { name: 'Whole Foods Market', payeeIds: [market] },
      ]),
    ).toMatchObject({ named: 3, joined: 1 });
    expect(await liveNames()).toEqual([
      'Blue Bottle Coffee',
      'Whole Foods Market',
    ]);

    // Named now, so it is not asked about again.
    const { ask, asked } = server({});
    await suggestPayeeNames(ask);
    expect(asked).toEqual([[]]);

    await runHandler(undo);
    expect(await liveNames()).toEqual([
      'BLUE BTL',
      'BLUEBOTTLE OAK',
      'WHOLEFDS MKT',
    ]);
  });

  it('joins the payee that has the name already', async () => {
    const mine = await db.insertPayee({ name: 'Blue Bottle' });
    const bank = await bankPayee('BLUE BTL');
    await apply([{ name: 'blue bottle', payeeIds: [bank] }]);
    expect(await liveNames()).toEqual(['Blue Bottle']);
    const row = await db.first<{ payee: string; imported_payee: string }>(
      'SELECT payee, imported_payee FROM v_transactions',
    );
    expect(row).toEqual({ payee: mine, imported_payee: 'BLUE BTL' });
  });

  it('leaves a payee the owner named since the list was made', async () => {
    const payee = await bankPayee('BLUE BTL');
    await app.handlers['payees-batch-change']({
      updated: [{ id: payee, name: 'My Cafe' }],
    });
    expect(
      await apply([{ name: 'Blue Bottle', payeeIds: [payee] }]),
    ).toMatchObject({
      named: 0,
    });
    expect(await liveNames()).toEqual(['My Cafe']);
  });
});
