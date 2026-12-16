import { reconcileTransactions } from '#server/accounts/sync';
import * as db from '#server/db';
import { loadMappings } from '#server/db/mappings';
import { runHandler } from '#server/mutators';
import { app } from '#server/payees/app';
import { createSchedule, updateSchedule } from '#server/schedules/app';
import {
  getRules,
  insertRule,
  loadRules,
  resetState,
  updatePayeeRenameRule,
} from '#server/transactions/transaction-rules';
import { undo } from '#server/undo';

beforeEach(async () => {
  await global.emptyDatabase()();
  resetState();
  await loadMappings();
  await loadRules();
});

describe('payees app', () => {
  describe('payees-get-rule-counts', () => {
    it('counts payee rules but excludes rules linked to completed schedules', async () => {
      const activePayeeId = await db.insertPayee({ name: 'Active Payee' });
      const completedPayeeId = await db.insertPayee({
        name: 'Completed Payee',
      });

      await insertRule({
        stage: 'pre',
        conditionsOp: 'and',
        conditions: [{ op: 'is', field: 'payee', value: activePayeeId }],
        actions: [{ op: 'set', field: 'category', value: null }],
      });

      const scheduleId = await createSchedule({
        conditions: [
          { op: 'is', field: 'payee', value: completedPayeeId },
          { op: 'is', field: 'date', value: '2020-12-20' },
        ],
      });
      await updateSchedule({
        schedule: { id: scheduleId, completed: true },
      });

      const counts = await app.handlers['payees-get-rule-counts']();

      expect(counts[activePayeeId]).toBe(1);
      expect(counts[completedPayeeId]).toBeUndefined();
    });
  });

  describe('names the bank sent', () => {
    const BANK_NAME = 'SQ *BLUE BTL 0423';
    let imports = 0;

    async function importRow(name: string) {
      const id = `row-${++imports}`;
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
      const row = await db.first<{ name: string; imported_payee: string }>(
        `SELECT p.name, t.imported_payee FROM v_transactions t
           JOIN payees p ON p.id = t.payee WHERE t.imported_id = ?`,
        [id],
      );
      return row!;
    }
    async function rename(id: string, name: string) {
      await app.handlers['payees-batch-change']({ updated: [{ id, name }] });
    }

    beforeEach(async () => {
      imports = 0;
      await db.insertAccount({ id: 'account', name: 'Card' });
      await db.insertPayee({ name: '', transfer_acct: 'account' });
    });

    it('keeps a new name when the bank sends the old one again', async () => {
      await importRow(BANK_NAME);
      const payee = await db.getPayeeByName('Blue Btl');
      await rename(payee!.id, 'Blue Bottle');

      // The bank's own name stays on the row.
      expect(await importRow(BANK_NAME)).toEqual({
        name: 'Blue Bottle',
        imported_payee: BANK_NAME,
      });

      await rename(payee!.id, 'Blue Bottle Coffee');
      expect((await importRow(BANK_NAME)).name).toBe('Blue Bottle Coffee');
      expect(getRules()).toHaveLength(1);
    });

    it('keeps a merge, and names the payee collected before it', async () => {
      await importRow(BANK_NAME);
      await importRow('BLUE BOTTLE OAK');
      const first = await db.getPayeeByName('Blue Btl');
      const second = await db.getPayeeByName('BLUE BOTTLE OAK');
      await rename(first!.id, 'Bottle');
      const targetId = await db.insertPayee({ name: 'Blue Bottle' });
      await app.handlers['payees-merge']({
        targetId,
        mergeIds: [first!.id, second!.id],
      });

      expect((await importRow(BANK_NAME)).name).toBe('Blue Bottle');
      expect((await importRow('BLUE BOTTLE OAK')).name).toBe('Blue Bottle');
    });

    it('adds no rule when the merge is told not to', async () => {
      await importRow(BANK_NAME);
      const payee = await db.getPayeeByName('Blue Btl');
      const targetId = await db.insertPayee({ name: 'Blue Bottle' });
      await app.handlers['payees-merge']({
        targetId,
        mergeIds: [payee!.id],
        keepBankNames: false,
      });
      expect(getRules()).toHaveLength(0);
    });

    it('adds no rule for a name no bank sent', async () => {
      const id = await db.insertPayee({ name: 'Cofee' });
      await rename(id, 'Coffee');
      expect(getRules()).toHaveLength(0);
    });

    it('leaves a bank name with the payee that already has it', async () => {
      await importRow(BANK_NAME);
      const payee = await db.getPayeeByName('Blue Btl');
      await rename(payee!.id, 'Blue Bottle');
      const other = await db.insertPayee({ name: BANK_NAME });
      await rename(other, 'Something else');

      expect((await importRow(BANK_NAME)).name).toBe('Blue Bottle');
      expect(getRules()).toHaveLength(1);
    });

    it('tidies a new name, and gives every store number the same payee', async () => {
      expect(await importRow(BANK_NAME)).toEqual({
        name: 'Blue Btl',
        imported_payee: BANK_NAME,
      });
      expect((await importRow('SQ *BLUE BTL 0777')).name).toBe('Blue Btl');

      const payee = await db.getPayeeByName('Blue Btl');
      await rename(payee!.id, 'Blue Bottle');
      expect((await importRow('SQ *BLUE BTL 0999')).name).toBe('Blue Bottle');
    });

    it('keeps the name the bank wrote when tidying is off', async () => {
      await db.insert('preferences', { id: 'tidy-bank-names', value: 'false' });
      expect((await importRow(BANK_NAME)).name).toBe('Sq *Blue Btl 0423');
      expect((await importRow('SQ *BLUE BTL 0777')).name).toBe(
        'Sq *Blue Btl 0777',
      );

      // A name the owner gave still covers stores not seen before.
      const payee = await db.getPayeeByName(BANK_NAME);
      await rename(payee!.id, 'Blue Bottle');
      expect((await importRow('SQ *BLUE BTL 0999')).name).toBe('Blue Bottle');
      // The other store has a payee of its own, which stays.
      expect((await importRow('SQ *BLUE BTL 0777')).name).toBe(
        'Sq *Blue Btl 0777',
      );
    });

    it('goes on with a payee made before names were tidied', async () => {
      await db.insertPayee({ name: 'Sq *Blue Btl 0423' });
      expect((await importRow(BANK_NAME)).name).toBe('Sq *Blue Btl 0423');
    });

    it('does not choose between two payees the number tells apart', async () => {
      const ids = await Promise.all(
        ['North', 'South'].map(name => db.insertPayee({ name })),
      );
      await updatePayeeRenameRule(['ACME 0001'], ids[0]);
      await updatePayeeRenameRule(['ACME 0002'], ids[1]);

      expect((await importRow('ACME 0001')).name).toBe('North');
      expect((await importRow('ACME 0002')).name).toBe('South');
      expect((await importRow('ACME 0003')).name).toBe('Acme');
    });

    it('takes the name and its rule back with one undo', async () => {
      await importRow(BANK_NAME);
      const payee = await db.getPayeeByName('Blue Btl');
      await runHandler(app.handlers['payees-batch-change'], {
        updated: [{ id: payee!.id, name: 'Blue Bottle' }],
      });
      expect(getRules()).toHaveLength(1);
      await runHandler(undo);
      expect(getRules()).toHaveLength(0);
      expect((await db.getPayee(payee!.id))?.name).toBe('Blue Btl');
    });
  });

  describe('category rules of merged payees', () => {
    async function payeeWithRule(name: string, category: string | null) {
      const id = await db.insertPayee({ name });
      if (category) {
        await insertRule({
          stage: null,
          conditionsOp: 'and',
          conditions: [{ op: 'is', field: 'payee', value: id }],
          actions: [{ op: 'set', field: 'category', value: category }],
        });
      }
      return id;
    }
    function categories() {
      return getRules().map(rule => rule.actions[0].value);
    }

    it('keeps the rule of the payee merged into', async () => {
      const merged = await payeeWithRule('Blue Btl', 'groceries');
      const targetId = await payeeWithRule('Blue Bottle', 'coffee');
      await app.handlers['payees-merge']({ targetId, mergeIds: [merged] });
      expect(categories()).toEqual(['coffee']);
    });

    it('keeps one of the others when that payee has none', async () => {
      const first = await payeeWithRule('Blue Btl', 'coffee');
      const second = await payeeWithRule('Blue Btl Oak', 'groceries');
      const targetId = await payeeWithRule('Blue Bottle', null);
      await app.handlers['payees-merge']({
        targetId,
        mergeIds: [first, second],
      });
      expect(categories()).toEqual(['coffee']);
      expect(getRules()[0].conditions[0].value).toBe(targetId);
    });
  });
});
