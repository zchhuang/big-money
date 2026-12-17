import { reconcileTransactions } from '#server/accounts/sync';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { runHandler } from '#server/mutators';
import { app } from '#server/payees/app';
import { setReadOnlySession } from '#server/read-only';
import {
  getRules,
  insertRule,
  loadRules,
  resetState,
} from '#server/transactions/transaction-rules';
import { undo } from '#server/undo';

let imports = 0;

beforeEach(async () => {
  await global.emptyDatabase()();
  resetState();
  await loadMappings();
  await loadRules();
  imports = 0;
  await db.insertAccount({ id: 'account', name: 'Card' });
  await db.insertPayee({ name: '', transfer_acct: 'account' });
});
afterEach(() => setReadOnlySession(false));

async function setTidying(value: 'true' | 'false') {
  await db.update('preferences', { id: 'tidy-bank-names', value });
}

/** Imports rows as the bank sync did before names were tidied. */
async function importedBefore(...bankNames: string[]) {
  await setTidying('false');
  for (const name of bankNames) await importRow(name);
  await setTidying('true');
}

async function importRow(name: string) {
  const id = `big-money:row-${++imports}`;
  await reconcileTransactions('account', [
    {
      account: 'account',
      // Too far apart to be matched with each other.
      date: `2026-${String(imports).padStart(2, '0')}-01`,
      amount: -500,
      imported_id: id,
      imported_payee: name,
      payee_name: name,
    },
  ]);
  return (await db.first<{ name: string }>(
    `SELECT p.name FROM v_transactions t JOIN payees p ON p.id = t.payee
      WHERE t.imported_id = ?`,
    [id],
  ))!.name;
}

async function liveNames() {
  return (await db.getPayees())
    .filter(payee => payee.transfer_acct == null)
    .map(payee => payee.name)
    .sort();
}

const tidy = () => runHandler(app.handlers['payees-tidy-names']);
const status = () => runHandler(app.handlers['payees-tidied']);
const undoTidied = () => runHandler(app.handlers['payees-tidied-undo']);

describe('payees-tidy-names', () => {
  it('tidies payees that were there before, and new rows still find them', async () => {
    await importedBefore('SQ *BLUE BTL 0423', 'CORNER DELI');
    expect(await liveNames()).toEqual(['Corner Deli', 'Sq *Blue Btl 0423']);

    expect(await tidy()).toEqual({ tidied: 1, shared: 0 });
    expect(await liveNames()).toEqual(['Blue Btl', 'Corner Deli']);
    expect(await importRow('SQ *BLUE BTL 0423')).toBe('Blue Btl');
    expect(await importRow('SQ *BLUE BTL 0999')).toBe('Blue Btl');
    // No rule: the owner did not name it, so AI may still be asked about it.
    expect(getRules()).toHaveLength(0);
    expect(await tidy()).toEqual({ tidied: 0, shared: 0 });
  });

  it('changes nothing with the setting off, or for someone who may only read', async () => {
    await importedBefore('SQ *BLUE BTL 0423');
    await setTidying('false');
    expect(await tidy()).toEqual({ tidied: 0, shared: 0 });
    await setTidying('true');
    setReadOnlySession(true);
    expect(await tidy()).toEqual({ tidied: 0, shared: 0 });
    expect(await liveNames()).toEqual(['Sq *Blue Btl 0423']);
  });

  it('leaves payees the owner named, has a rule for, or dismissed', async () => {
    await importedBefore('ACME 0001', 'BOLT 0002', 'CRANE 0003', 'DUNE 0004');
    const id = async (name: string) => (await db.getPayeeByName(name))!.id;
    await app.handlers['payees-batch-change']({
      updated: [{ id: await id('Acme 0001'), name: 'Works 9999' }],
    });
    await insertRule({
      stage: 'pre',
      conditionsOp: 'and',
      conditions: [{ op: 'contains', field: 'imported_payee', value: 'bolt' }],
      actions: [{ op: 'set', field: 'payee', value: await id('Bolt 0002') }],
    });
    await db.insert('preferences', {
      id: `dismissed-payee-name:${await id('Crane 0003')}`,
      value: 'true',
    });
    // Typed by hand: no bank sent it.
    await db.insertPayee({ name: 'Flat 1234' });

    expect(await tidy()).toEqual({ tidied: 1, shared: 0 });
    expect(await liveNames()).toEqual([
      'Bolt 0002',
      'Crane 0003',
      'Dune',
      'Flat 1234',
      'Works 9999',
    ]);
  });

  it('leaves payees that would end up with one name, and counts them', async () => {
    await importedBefore('ACME 0001', 'ACME 0002', 'SQ *BLUE BTL 0423');
    await db.insertPayee({ name: 'Blue Btl' });
    expect(await tidy()).toEqual({ tidied: 0, shared: 3 });
    expect(await liveNames()).toEqual([
      'Acme 0001',
      'Acme 0002',
      'Blue Btl',
      'Sq *Blue Btl 0423',
    ]);
    expect(await status()).toEqual({ tidied: 0, shared: 3 });
  });

  it('can be undone later, and then does not do it again', async () => {
    await importedBefore('SQ *BLUE BTL 0423', 'ACME 0001');
    await tidy();
    expect(await status()).toEqual({ tidied: 2, shared: 0 });
    // Renamed by the owner since, so it is theirs.
    await app.handlers['payees-batch-change']({
      updated: [{ id: (await db.getPayeeByName('Acme'))!.id, name: 'Works' }],
    });
    expect(await status()).toEqual({ tidied: 1, shared: 0 });

    expect(await undoTidied()).toEqual({ undone: 1 });
    expect(await liveNames()).toEqual(['Sq *Blue Btl 0423', 'Works']);
    expect(await tidy()).toEqual({ tidied: 0, shared: 0 });
    expect(await status()).toEqual({ tidied: 0, shared: 0 });
    expect(await importRow('SQ *BLUE BTL 0423')).toBe('Sq *Blue Btl 0423');
  });
});

describe('payees-apply-names, with the rest tidied', () => {
  const applyAll = (names: Array<{ name: string; payeeIds: string[] }> = []) =>
    runHandler(app.handlers['payees-apply-names'], { names, isAll: true });

  it('uses the names, joins what shares one, and undoes it all at once', async () => {
    await importedBefore('ACME 0001', 'ACME 0002', 'BLUE BTL OAK', 'DUNE 0004');
    const before = await liveNames();
    const blue = (await db.getPayeeByName('Blue Btl Oak'))!.id;
    const result = await applyAll([
      { name: 'Blue Bottle Coffee', payeeIds: [blue] },
    ]);
    expect(result).toMatchObject({ named: 4, joined: 1 });
    expect(result.payeeIds).toHaveLength(4);
    expect(await liveNames()).toEqual(['Acme', 'Blue Bottle Coffee', 'Dune']);
    expect(await importRow('ACME 0002')).toBe('Acme');

    const rows = await db.all('SELECT 1 FROM v_transactions');
    expect(rows).toHaveLength(5);
    await runHandler(undo);
    expect(await liveNames()).toEqual(before);
  });

  it('leaves the bank wording of dismissed payees, and of all with the setting off', async () => {
    await importedBefore('ACME 0001', 'DUNE 0004');
    await db.insert('preferences', {
      id: `dismissed-payee-name:${(await db.getPayeeByName('Acme 0001'))!.id}`,
      value: 'true',
    });
    await setTidying('false');
    expect(await applyAll()).toMatchObject({ named: 0 });
    await setTidying('true');
    expect(await applyAll()).toMatchObject({ named: 1 });
    expect(await liveNames()).toEqual(['Acme 0001', 'Dune']);
  });
});
