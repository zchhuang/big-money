import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { getRenameRuleNames } from '#server/transactions/transaction-rules';
import { tidyBankName } from '#shared/bank-names';
import { q } from '#shared/query';
import type { PayeeEntity } from '#types/models';

// Which payee a bank's name belongs to (docs/big-money/ARCHITECTURE_LEDGER.md,
// L045 and L046). The payee is the merchant and its rename rule holds the
// names the bank sent, so there is nothing to store here.

type Owner = {
  payeeId: PayeeEntity['id'];
  /** A rename rule says so, so a new name for the payee does not matter. */
  isRemembered: boolean;
};

export type BankNameLookup = (bankName: string) => Owner | null;

function keyOf(name: string) {
  return name.trim().toLowerCase();
}

/** Whether new names are tidied; on unless it was turned off. */
export async function isTidyingBankNames(): Promise<boolean> {
  const { data } = await aqlQuery(
    q('preferences').filter({ id: 'tidy-bank-names' }).select('value'),
  );
  return String(data[0]?.value ?? 'true') === 'true';
}

/**
 * Finds the payee for a bank's name, the closest match first: the very name in
 * a rename rule, a payee called that, then the same two without store numbers
 * and the like. A payee's own tidied name counts only when `tidy` is on; one
 * the owner renamed covers its other stores either way.
 */
export async function createBankNameLookup({
  tidy,
}: {
  tidy: boolean;
}): Promise<BankNameLookup> {
  const payees = await db.all<Pick<db.DbPayee, 'id' | 'name'>>(
    'SELECT id, name FROM payees WHERE tombstone = 0 AND transfer_acct IS NULL',
  );
  const live = new Set(payees.map(payee => payee.id));
  const byName = new Map<string, PayeeEntity['id']>();
  for (const { id, name } of payees) {
    if (name && !byName.has(keyOf(name))) byName.set(keyOf(name), id);
  }

  const renamed = new Map<string, PayeeEntity['id']>();
  // Null when rules disagree: then the number did tell two payees apart.
  const renamedTidy = new Map<string, PayeeEntity['id'] | null>();
  for (const { name, payeeId } of getRenameRuleNames()) {
    if (!live.has(payeeId)) continue;
    renamed.set(keyOf(name), payeeId);
    const key = keyOf(tidyBankName(name));
    const other = renamedTidy.get(key);
    renamedTidy.set(
      key,
      other === undefined || other === payeeId ? payeeId : null,
    );
  }

  return bankName => {
    const name = keyOf(bankName);
    if (name === '') return null;
    const tidyName = keyOf(tidyBankName(bankName));
    const candidates = [
      { payeeId: renamed.get(name), isRemembered: true },
      { payeeId: byName.get(name), isRemembered: false },
      { payeeId: renamedTidy.get(tidyName), isRemembered: true },
      {
        payeeId: tidy ? byName.get(tidyName) : undefined,
        isRemembered: false,
      },
    ];
    for (const { payeeId, isRemembered } of candidates) {
      if (payeeId) return { payeeId, isRemembered };
    }
    return null;
  };
}

/**
 * The names the bank sent that find one of these payees only by what it is
 * called now. Once it is renamed or merged they would find nothing, and the
 * next import would make the old payee again.
 */
export async function getForgettableBankNames(
  payeeIds: ReadonlyArray<PayeeEntity['id']>,
): Promise<Map<PayeeEntity['id'], string[]>> {
  const names = new Map<PayeeEntity['id'], string[]>();
  if (payeeIds.length === 0) return names;

  const wanted = new Set(payeeIds);
  const find = await createBankNameLookup({ tidy: true });
  const imported = await db.all<{ name: string }>(
    `SELECT DISTINCT TRIM(imported_description) AS name FROM transactions
      WHERE tombstone = 0 AND imported_description IS NOT NULL`,
  );
  for (const { name } of imported) {
    const owner = find(name);
    if (owner && !owner.isRemembered && wanted.has(owner.payeeId)) {
      names.set(owner.payeeId, [...(names.get(owner.payeeId) ?? []), name]);
    }
  }
  return names;
}

/**
 * The payee for a name a bank sent, made when there is none. For a row written
 * without Actual's import.
 */
export async function payeeForBankName(
  bankName: string,
): Promise<PayeeEntity['id']> {
  const tidy = await isTidyingBankNames();
  const find = await createBankNameLookup({ tidy });
  return (
    find(bankName)?.payeeId ??
    (await db.insertPayee({ name: tidy ? tidyBankName(bankName) : bankName }))
  );
}
