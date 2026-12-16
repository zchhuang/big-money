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
      const payee = await db.getPayeeByName(BANK_NAME);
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
      const first = await db.getPayeeByName(BANK_NAME);
      const second = await db.getPayeeByName('BLUE BOTTLE OAK');
      await rename(first!.id, 'Blue Btl');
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
      const payee = await db.getPayeeByName(BANK_NAME);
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
      const payee = await db.getPayeeByName(BANK_NAME);
      await rename(payee!.id, 'Blue Bottle');
      const other = await db.insertPayee({ name: BANK_NAME });
      await rename(other, 'Something else');

      expect((await importRow(BANK_NAME)).name).toBe('Blue Bottle');
      expect(getRules()).toHaveLength(1);
    });

    it('takes the name and its rule back with one undo', async () => {
      await importRow(BANK_NAME);
      const payee = await db.getPayeeByName(BANK_NAME);
      await runHandler(app.handlers['payees-batch-change'], {
        updated: [{ id: payee!.id, name: 'Blue Bottle' }],
      });
      expect(getRules()).toHaveLength(1);
      await runHandler(undo);
      expect(getRules()).toHaveLength(0);
      expect((await db.getPayee(payee!.id))?.name).toBe('Sq *Blue Btl 0423');
    });
  });
});
