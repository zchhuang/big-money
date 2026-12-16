import * as db from '#server/db';
import { batchMessages } from '#server/sync';

/** What one automatic run categorized: transaction ID to category ID. */
export type AutomaticRun = { at: string; items: Record<string, string> };

/** A transaction that still has the category it was given automatically. */
export type AutomaticItem = {
  id: string;
  date: string;
  payee: string;
  account: string;
  amount: number;
  category: string;
};
export type AutomaticBatch = {
  run: string;
  at: string;
  items: AutomaticItem[];
};

const PREFIX = 'auto-categorized:';
/** How long a run is listed. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const CHUNK = 500;

export async function isAutomaticOn(): Promise<boolean> {
  const row = await db.first<{ value: string }>(
    "SELECT value FROM preferences WHERE id = 'auto-categorize'",
  );
  return row?.value === 'true';
}

function parseRun(value: string | null): AutomaticRun | null {
  if (!value) return null;
  try {
    const run = JSON.parse(value) as Partial<AutomaticRun> | null;
    return typeof run?.at === 'string' &&
      !!run.items &&
      typeof run.items === 'object'
      ? { at: run.at, items: run.items }
      : null;
  } catch {
    return null;
  }
}

async function readRuns() {
  const rows = await db.all<{ id: string; value: string | null }>(
    `SELECT id, value FROM preferences WHERE id LIKE '${PREFIX}%' AND value != ''`,
  );
  return rows.map(({ id, value }) => ({
    id: id.slice(PREFIX.length),
    run: parseRun(value),
  }));
}

/**
 * Records a run in the budget, so that every device can show and undo it, and
 * empties the records of runs no longer listed.
 */
export async function recordRun(id: string, run: AutomaticRun) {
  const known = await readRuns();
  const oldest = Date.parse(run.at) - KEPT_MS;
  await batchMessages(async () => {
    await db.update('preferences', {
      id: PREFIX + id,
      value: JSON.stringify(run),
    });
    for (const { id, run } of known) {
      if (!run || !(Date.parse(run.at) >= oldest)) {
        await db.update('preferences', { id: PREFIX + id, value: '' });
      }
    }
  });
}

/**
 * What was categorized automatically of late and still is, newest run first.
 * What was undone, deleted or given another category since is the person's.
 */
export async function listAutomatic(
  now = Date.now(),
): Promise<AutomaticBatch[]> {
  const runs = (await readRuns())
    .flatMap(({ id, run }) =>
      run && Date.parse(run.at) >= now - KEPT_MS ? [{ id, run }] : [],
    )
    .sort((a, b) => b.run.at.localeCompare(a.run.at));
  if (runs.length === 0) return [];

  // A category merged into another since is that other one now.
  const mapping = new Map(
    (
      await db.all<{ id: string; transferId: string | null }>(
        'SELECT id, transferId FROM category_mapping',
      )
    ).map(row => [row.id, row.transferId ?? row.id]),
  );
  const ids = [...new Set(runs.flatMap(({ run }) => Object.keys(run.items)))];
  const rows = new Map<string, AutomaticItem>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const found = await db.all<{
      id: string;
      date: number;
      payee: string | null;
      account: string;
      amount: number;
      category: string;
    }>(
      `SELECT t.id, t.date, COALESCE(p.name, t.imported_payee) AS payee,
              t.account, t.amount, t.category
         FROM v_transactions_internal_alive t
         LEFT JOIN payees p ON p.id = t.payee AND p.tombstone = 0
        WHERE t.category IS NOT NULL
          AND t.id IN (${chunk.map(() => '?').join(',')})`,
      chunk,
    );
    for (const row of found) {
      rows.set(row.id, {
        ...row,
        date: db.fromDateRepr(row.date),
        payee: row.payee ?? '',
      });
    }
  }
  return runs.flatMap(({ id, run }) => {
    const items = Object.entries(run.items).flatMap(([txId, category]) => {
      const row = rows.get(txId);
      return row && row.category === (mapping.get(category) ?? category)
        ? [row]
        : [];
    });
    return items.length > 0 ? [{ run: id, at: run.at, items }] : [];
  });
}

/**
 * Takes the category back off these, if it is still the automatic one. Returns
 * how many that were; they wait in Review again.
 */
export async function undoAutomatic({
  ids,
}: {
  ids: string[];
}): Promise<{ undone: number }> {
  const wanted = new Set(ids);
  const standing = (await listAutomatic())
    .flatMap(batch => batch.items)
    .filter(item => wanted.has(item.id));
  await batchMessages(async () => {
    for (const { id } of standing) {
      await db.updateTransaction({ id, category: null });
    }
  });
  return { undone: standing.length };
}
