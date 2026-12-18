import * as db from '#server/db';
import { batchMessages } from '#server/sync';

/**
 * What put a category on a transaction no one saw: automatic categorizing
 * after a bank sync, Categorize or Categorize all, or a saved category (one of
 * the owner's rules) as the transaction arrived. Records from before kinds
 * were kept are `automatic`.
 */
export type AppliedKind = 'automatic' | 'categorize' | 'saved';
/** Why that category: an AI, the owner's past choices, or one of their rules. */
export type AppliedSource = 'ai' | 'correction' | 'rule';
export type AppliedReason = {
  category: string;
  source: AppliedSource;
  /** The AI's model, when an AI suggested it. */
  model?: string;
};

/**
 * What one run categorized: transaction ID to its category ID, or to the
 * category and why (older records hold the ID alone).
 */
export type AutomaticRun = {
  at: string;
  kind?: AppliedKind;
  items: Record<string, string | AppliedReason>;
};

/** A transaction that still has the category it was given unseen. */
export type AutomaticItem = {
  id: string;
  date: string;
  payee: string;
  account: string;
  amount: number;
  category: string;
  /** Null for records from before reasons were kept. */
  source: AppliedSource | null;
  model: string | null;
};
export type AutomaticBatch = {
  run: string;
  at: string;
  kind: AppliedKind;
  items: AutomaticItem[];
};

const KINDS: readonly string[] = ['automatic', 'categorize', 'saved'];
const SOURCES: readonly string[] = ['ai', 'correction', 'rule'];

function reasonOf(value: string | AppliedReason): {
  category: string;
  source: AppliedSource | null;
  model: string | null;
} {
  if (typeof value === 'string') {
    return { category: value, source: null, model: null };
  }
  return {
    category: value.category,
    source: SOURCES.includes(value.source) ? value.source : null,
    model: typeof value.model === 'string' ? value.model : null,
  };
}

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
      ? {
          at: run.at,
          kind:
            typeof run.kind === 'string' && KINDS.includes(run.kind)
              ? run.kind
              : 'automatic',
          items: run.items,
        }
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
  const rows = new Map<string, Omit<AutomaticItem, 'source' | 'model'>>();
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
  // A transaction categorized unseen twice is listed once, by its latest run.
  const listed = new Set<string>();
  return runs.flatMap(({ id, run }) => {
    const items = Object.entries(run.items).flatMap(([txId, value]) => {
      const row = rows.get(txId);
      const { category, source, model } = reasonOf(value);
      if (
        !row ||
        listed.has(txId) ||
        row.category !== (mapping.get(category) ?? category)
      ) {
        return [];
      }
      listed.add(txId);
      return [{ ...row, source, model }];
    });
    return items.length > 0
      ? [{ run: id, at: run.at, kind: run.kind ?? 'automatic', items }]
      : [];
  });
}

/**
 * The owner checked these and their categories stand: they leave the list, on
 * every device. Returns how many were listed.
 */
export async function confirmAutomatic({
  ids,
}: {
  ids: string[];
}): Promise<{ confirmed: number }> {
  const wanted = new Set(ids);
  const confirmed = new Set<string>();
  const changed: { id: string; run: AutomaticRun }[] = [];
  for (const { id, run } of await readRuns()) {
    if (!run) continue;
    const kept = Object.entries(run.items).filter(([txId]) => {
      const isWanted = wanted.has(txId);
      if (isWanted) confirmed.add(txId);
      return !isWanted;
    });
    if (kept.length < Object.keys(run.items).length) {
      changed.push({ id, run: { ...run, items: Object.fromEntries(kept) } });
    }
  }
  if (changed.length === 0) return { confirmed: 0 };
  await batchMessages(async () => {
    for (const { id, run } of changed) {
      await db.update('preferences', {
        id: PREFIX + id,
        value: Object.keys(run.items).length > 0 ? JSON.stringify(run) : '',
      });
    }
  });
  return { confirmed: confirmed.size };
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
