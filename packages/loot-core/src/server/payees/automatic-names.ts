import { v4 as uuidv4 } from 'uuid';

import * as db from '#server/db';
import { isReadOnlySession } from '#server/read-only';
import { batchMessages } from '#server/sync';
import { tidyBankName } from '#shared/bank-names';
import type { PayeeEntity } from '#types/models';

import { isTidyingBankNames } from './bank-names';
import { getDismissedPayees, getUnnamedPayees } from './suggest-names';

// Tidies, unasked, the payees that were there before names were tidied as they
// arrive (docs/big-money/ARCHITECTURE_LEDGER.md, L046 and L056). All of it
// happens here: no name leaves the device.

/** What one run renamed, kept in the budget so that any device can undo it. */
type TidiedRun = {
  at: string;
  names: Record<PayeeEntity['id'], { from: string; to: string }>;
};

export type TidyResult = {
  tidied: number;
  /** Left alone, as their tidy name is another payee's too. */
  shared: number;
};

const PREFIX = 'tidied-payees:';
/** How long a run can be undone. */
const LISTED_MS = 30 * 24 * 60 * 60 * 1000;

function keyOf(name: string) {
  return name.trim().toLowerCase();
}

function parseRun(value: string | null): TidiedRun | null {
  try {
    const run = JSON.parse(value ?? '') as Partial<TidiedRun> | null;
    return typeof run?.at === 'string' &&
      !!run.names &&
      typeof run.names === 'object'
      ? { at: run.at, names: run.names }
      : null;
  } catch {
    return null;
  }
}

async function readRuns(): Promise<TidiedRun[]> {
  const rows = await db.all<{ value: string | null }>(
    `SELECT value FROM preferences WHERE id LIKE '${PREFIX}%'`,
  );
  return rows.flatMap(({ value }) => parseRun(value) ?? []);
}

/** Payees that still have the bank's wording and could have a tidy name. */
export async function getTidyNames(): Promise<
  Array<{ id: PayeeEntity['id']; from: string; to: string }>
> {
  const unnamed = await getUnnamedPayees();
  for (const id of await getDismissedPayees()) unnamed.delete(id);
  return [...unnamed].flatMap(([id, { name, bankNames }]) => {
    const to = tidyBankName(name);
    return to !== name && bankNames.some(sent => keyOf(sent) === keyOf(name))
      ? [{ id, from: name, to }]
      : [];
  });
}

/**
 * What to rename without being asked. A name two payees would share joins
 * them, which is for a person to say. One tidied before and not tidy now was
 * undone, and stays so.
 */
async function planTidying() {
  const before = new Set(
    (await readRuns()).flatMap(run => Object.keys(run.names)),
  );
  const found = (await isTidyingBankNames())
    ? (await getTidyNames()).filter(({ id }) => !before.has(id))
    : [];
  const uses = new Map<string, number>();
  const wanted = [
    ...found.map(({ to }) => to),
    ...(await db.getPayees()).map(payee => payee.name ?? ''),
  ];
  for (const name of wanted) {
    uses.set(keyOf(name), (uses.get(keyOf(name)) ?? 0) + 1);
  }
  const names = found.filter(
    // Its own name is in the list too when only the spaces change.
    ({ from, to }) =>
      uses.get(keyOf(to)) === (keyOf(from) === keyOf(to) ? 2 : 1),
  );
  return { names, shared: found.length - names.length };
}

/** Tidies the names that are still the bank's, unless that is turned off. */
export async function tidyPayeeNames(): Promise<TidyResult> {
  if (isReadOnlySession()) return { tidied: 0, shared: 0 };
  const { names, shared } = await planTidying();
  if (names.length > 0) {
    const run: TidiedRun = {
      at: new Date().toISOString(),
      names: Object.fromEntries(
        names.map(({ id, from, to }) => [id, { from, to }]),
      ),
    };
    await batchMessages(async () => {
      await db.update('preferences', {
        id: PREFIX + uuidv4(),
        value: JSON.stringify(run),
      });
      // No rename rule: imports find a tidied payee as they are, and a rule
      // would say that the owner named it.
      for (const { id, to } of names) await db.updatePayee({ id, name: to });
    });
  }
  return { tidied: names.length, shared };
}

/** What of late was tidied and still is. */
async function listTidied() {
  const oldest = Date.now() - LISTED_MS;
  const runs = (await readRuns()).filter(run => Date.parse(run.at) >= oldest);
  const payees = new Map((await db.getPayees()).map(p => [p.id, p.name]));
  return new Map(
    runs.flatMap(run =>
      Object.entries<TidiedRun['names'][string]>(run.names).flatMap(
        ([id, { from, to }]) =>
          payees.get(id) === to ? [[id, from] as const] : [],
      ),
    ),
  );
}

/** For the Payees page: what can be undone, and what waits for Rename all. */
export async function getTidied(): Promise<TidyResult> {
  const [tidied, { shared }] = await Promise.all([listTidied(), planTidying()]);
  return { tidied: tidied.size, shared };
}

/** Gives back the bank's wording where the tidy name still stands. */
export async function undoTidied(): Promise<{ undone: number }> {
  const tidied = await listTidied();
  await batchMessages(async () => {
    for (const [id, name] of tidied) await db.updatePayee({ id, name });
  });
  return { undone: tidied.size };
}
