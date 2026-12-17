import { createApp } from '#server/app';
import * as db from '#server/db';
import { askAiNames } from '#server/inference/app';
import { payeeModel } from '#server/models';
import { mutator } from '#server/mutators';
import { getCompletedScheduleRuleIds } from '#server/schedules/app';
import { batchMessages } from '#server/sync';
import * as rules from '#server/transactions/transaction-rules';
import { undoable } from '#server/undo';
import { DEFAULT_MAX_DISTANCE_METERS } from '#shared/constants';
import type { Diff } from '#shared/util';
import type {
  NearbyPayeeEntity,
  PayeeEntity,
  PayeeLocationEntity,
  RuleEntity,
} from '#types/models';

import {
  getTidied,
  getTidyNames,
  tidyPayeeNames,
  undoTidied,
} from './automatic-names';
import { getForgettableBankNames, isTidyingBankNames } from './bank-names';
import { getUnnamedPayees, suggestPayeeNames } from './suggest-names';

export type PayeesHandlers = {
  'payee-create': typeof createPayee;
  'common-payees-get': typeof getCommonPayees;
  'payees-get': typeof getPayees;
  'payees-get-orphaned': typeof getOrphanedPayees;
  'payees-get-rule-counts': typeof getPayeeRuleCounts;
  'payees-merge': typeof mergePayees;
  'payees-batch-change': typeof batchChangePayees;
  'payees-suggest-names': typeof suggestNames;
  'payees-apply-names': typeof applyPayeeNames;
  'payees-tidy-names': typeof tidyPayeeNames;
  'payees-tidied': typeof getTidied;
  'payees-tidied-undo': typeof undoTidied;
  'payees-check-orphaned': typeof checkOrphanedPayees;
  'payees-get-rules': typeof getPayeeRules;
  'payee-location-create': typeof createPayeeLocation;
  'payee-locations-get': typeof getPayeeLocations;
  'payee-location-delete': typeof deletePayeeLocation;
  'payees-get-nearby': typeof getNearbyPayees;
};

export const app = createApp<PayeesHandlers>();
app.method('payee-create', mutator(undoable(createPayee)));
app.method('common-payees-get', getCommonPayees);
app.method('payees-get', getPayees);
app.method('payees-get-orphaned', getOrphanedPayees);
app.method('payees-get-rule-counts', getPayeeRuleCounts);
app.method(
  'payees-merge',
  mutator(
    undoable(mergePayees, args => ({
      mergeIds: args.mergeIds,
      targetId: args.targetId,
    })),
  ),
);
app.method('payees-batch-change', mutator(undoable(batchChangePayees)));
app.method('payees-suggest-names', suggestNames);
app.method('payees-apply-names', mutator(undoable(applyPayeeNames)));
// Not undoable, as nobody pressed anything: Cmd/Ctrl+Z must take back what the
// person did last. The Payees page undoes this.
app.method('payees-tidy-names', mutator(tidyPayeeNames));
app.method('payees-tidied', getTidied);
app.method('payees-tidied-undo', mutator(undoable(undoTidied)));
app.method('payees-check-orphaned', checkOrphanedPayees);
app.method('payees-get-rules', getPayeeRules);
app.method('payee-location-create', mutator(createPayeeLocation));
app.method('payee-locations-get', getPayeeLocations);
app.method('payee-location-delete', mutator(deletePayeeLocation));
app.method('payees-get-nearby', getNearbyPayees);

async function createPayee({ name }: { name: PayeeEntity['name'] }) {
  return db.insertPayee({ name });
}

async function getCommonPayees(): Promise<PayeeEntity[]> {
  // TODO: Update to an AQL query. Server must return AQL entities not the raw DB data.
  return (await db.getCommonPayees()).map(p => payeeModel.fromDb(p));
}

async function getPayees(): Promise<PayeeEntity[]> {
  // TODO: Update to an AQL query. Server must return AQL entities not the raw DB data.
  return (await db.getPayees()).map(p => payeeModel.fromDb(p));
}

async function getOrphanedPayees(): Promise<Array<Pick<PayeeEntity, 'id'>>> {
  return await db.syncGetOrphanedPayees();
}

async function getPayeeRuleCounts() {
  const payeeCounts: Record<PayeeEntity['id'], number> = {};
  const completedScheduleRules = new Set(await getCompletedScheduleRuleIds());

  rules.iterateIds(rules.getRules(), 'payee', (rule, id) => {
    if (rule.id && completedScheduleRules.has(rule.id)) {
      return;
    }

    if (payeeCounts[id] == null) {
      payeeCounts[id] = 0;
    }
    payeeCounts[id]++;
  });

  return payeeCounts;
}

async function getOrdinaryPayees(ids: Array<PayeeEntity['id']>) {
  const payees = await Promise.all(ids.map(id => db.getPayee(id)));
  // A transfer payee takes its name from its account.
  return payees.filter(
    (payee): payee is db.DbPayee =>
      payee != null && payee.transfer_acct == null,
  );
}

async function mergePayees({
  targetId,
  mergeIds,
  keepBankNames = true,
}: {
  targetId: PayeeEntity['id'];
  mergeIds: Array<PayeeEntity['id']>;
  /** Send what the bank calls the merged payees to the target from now on. */
  keepBankNames?: boolean;
}) {
  const [target] = await getOrdinaryPayees([targetId]);
  if (!target) return;
  const merged = (await getOrdinaryPayees(mergeIds)).filter(
    payee => payee.id !== targetId,
  );
  const bankNames = keepBankNames
    ? await getForgettableBankNames(merged.map(payee => payee.id))
    : new Map<PayeeEntity['id'], string[]>();
  await joinPayees(targetId, mergeIds, [...bankNames.values()].flat());
}

/** Makes one payee of several, which gets these names of the bank's. */
async function joinPayees(
  targetId: PayeeEntity['id'],
  mergeIds: Array<PayeeEntity['id']>,
  names: string[],
) {
  const targetRuleIds = new Set(
    rules.getRulesForPayee(targetId).flatMap(rule => rule.getId() ?? []),
  );

  await db.mergePayees(targetId, mergeIds);

  if (names.length > 0) {
    await rules.updatePayeeRenameRule(names, targetId);
  }
  await rules.keepOneCategoryRule(targetId, targetRuleIds);
}

async function batchChangePayees({
  added,
  deleted,
  updated,
}: Partial<Diff<PayeeEntity>>): Promise<void> {
  const newNames = new Map(
    (updated ?? []).flatMap(({ id, name }) =>
      id && name ? [[id, name] as const] : [],
    ),
  );
  const bankNames = await getForgettableBankNames(
    (await getOrdinaryPayees([...newNames.keys()]))
      .filter(
        payee =>
          payee.name.toLowerCase() !== newNames.get(payee.id)?.toLowerCase(),
      )
      .map(payee => payee.id),
  );

  await batchMessages(async () => {
    if (deleted) {
      await Promise.all(
        deleted.map(p => ({ id: p.id })).map(p => db.deletePayee(p)),
      );
    }

    if (added) {
      await Promise.all(
        added.map(p => payeeModel.toDb(p)).map(p => db.insertPayee(p)),
      );
    }

    if (updated) {
      await Promise.all(
        updated
          .map(p => payeeModel.toDb(p as PayeeEntity, { update: true }))
          .map(p => db.updatePayee(p)),
      );
    }
  });

  for (const [id, names] of bankNames) {
    await rules.updatePayeeRenameRule(names, id);
  }
}

async function suggestNames(options?: { isUnseen?: boolean }) {
  return suggestPayeeNames(askAiNames, options);
}

/**
 * Gives payees the names the owner chose from the suggestions, all in one
 * undo. Payees given one name become one payee, and join the payee that has
 * that name already. One the owner named in the meantime is left alone.
 *
 * With `isAll`, every other name that is still the bank's is tidied as well,
 * unless that is turned off.
 */
async function applyPayeeNames({
  names,
  isAll = false,
}: {
  names: Array<{ name: string; payeeIds: Array<PayeeEntity['id']> }>;
  isAll?: boolean;
}): Promise<{
  named: number;
  /** Of those, how many are one with another payee now. */
  joined: number;
  payeeIds: Array<PayeeEntity['id']>;
}> {
  const unnamed = await getUnnamedPayees();
  const payeeIds: Array<PayeeEntity['id']> = [];
  let joined = 0;

  async function give(
    chosen: string,
    wanted: Array<PayeeEntity['id']>,
    { keepBankNames }: { keepBankNames: boolean },
  ) {
    const name = chosen.trim();
    if (name === '') return;
    const ids = wanted.filter(id => unnamed.has(id));
    if (ids.length === 0) return;

    const sameName = (await db.getPayees()).filter(
      payee =>
        payee.transfer_acct == null &&
        payee.name?.toLowerCase() === name.toLowerCase(),
    );
    const existing =
      sameName.find(payee => ids.includes(payee.id)) ?? sameName[0];
    const targetId = existing?.id ?? ids[0];
    if (ids.includes(targetId)) {
      await db.updatePayee({ id: targetId, name });
    }
    const mergeIds = ids.filter(id => id !== targetId);
    // What only changed its capitals is still found by its name.
    const renamed = existing ? mergeIds : ids;
    const bankNames = keepBankNames
      ? renamed.flatMap(id => unnamed.get(id)?.bankNames ?? [])
      : [];
    if (mergeIds.length > 0) {
      await joinPayees(targetId, mergeIds, bankNames);
    } else if (bankNames.length > 0) {
      await rules.updatePayeeRenameRule(bankNames, targetId);
    }
    for (const id of ids) unnamed.delete(id);
    payeeIds.push(...ids);
    joined += mergeIds.length;
  }

  for (const { name, payeeIds: wanted } of names) {
    await give(name, wanted, { keepBankNames: true });
  }
  if (isAll && (await isTidyingBankNames())) {
    const byName = new Map<string, { name: string; ids: string[] }>();
    for (const { id, to } of await getTidyNames()) {
      const key = to.toLowerCase();
      const group = byName.get(key) ?? { name: to, ids: [] };
      group.ids.push(id);
      byName.set(key, group);
    }
    // No rename rule, as when a name is tidied on arrival: AI may still be
    // asked what the business is called.
    for (const { name, ids } of byName.values()) {
      await give(name, ids, { keepBankNames: false });
    }
  }
  return { named: payeeIds.length, joined, payeeIds };
}

async function checkOrphanedPayees({
  ids,
}: {
  ids: Array<PayeeEntity['id']>;
}): Promise<Array<PayeeEntity['id']>> {
  const orphaned = new Set(await db.getOrphanedPayees());
  return ids.filter(id => orphaned.has(id));
}

async function getPayeeRules({
  id,
}: {
  id: PayeeEntity['id'];
}): Promise<RuleEntity[]> {
  return rules.getRulesForPayee(id).map(rule => rule.serialize());
}

async function createPayeeLocation({
  payeeId,
  latitude,
  longitude,
}: {
  payeeId: PayeeEntity['id'];
  latitude: number;
  longitude: number;
}): Promise<PayeeLocationEntity['id']> {
  const created_at = Date.now();

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error(
      'Invalid coordinates: latitude must be between -90 and 90, longitude must be between -180 and 180',
    );
  }

  return await db.insertWithUUID('payee_locations', {
    payee_id: payeeId,
    latitude,
    longitude,
    created_at,
  });
}

async function getPayeeLocations({
  payeeId,
}: {
  payeeId?: PayeeEntity['id'];
} = {}): Promise<PayeeLocationEntity[]> {
  let query = 'SELECT * FROM payee_locations WHERE tombstone IS NOT 1';
  let params: string[] = [];

  if (payeeId) {
    query += ' AND payee_id = ?';
    params = [payeeId];
  }

  query += ' ORDER BY created_at DESC';

  return db.runQuery<PayeeLocationEntity>(query, params, true);
}

async function deletePayeeLocation({
  id,
}: {
  id: PayeeLocationEntity['id'];
}): Promise<void> {
  await db.delete_('payee_locations', id);
}

// Type for the raw query result that combines PayeeEntity and PayeeLocationEntity fields
type NearbyPayeeQueryResult = Pick<
  db.DbPayee,
  | 'id'
  | 'name'
  | 'transfer_acct'
  | 'favorite'
  | 'learn_categories'
  | 'tombstone'
> &
  Omit<PayeeLocationEntity, 'id'> & {
    // PayeeLocationEntity's id renamed to location_id
    location_id: PayeeLocationEntity['id'];
    // Calculated distance from SQL
    distance: number;
  };
async function getNearbyPayees({
  latitude,
  longitude,
  maxDistance = DEFAULT_MAX_DISTANCE_METERS,
}: {
  latitude: number;
  longitude: number;
  maxDistance?: number;
}): Promise<NearbyPayeeEntity[]> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error(
      'Invalid coordinates: latitude must be between -90 and 90, longitude must be between -180 and 180',
    );
  }

  if (!Number.isFinite(maxDistance) || maxDistance <= 0) {
    throw new Error(
      'Invalid maxDistance: must be a finite positive number greater than 0',
    );
  }

  // Get the closest location for each payee within maxDistance using window functions
  const query = `
    WITH payee_distances AS (
      SELECT
        pl.id as location_id,
        pl.payee_id,
        pl.latitude,
        pl.longitude,
        pl.created_at,
        p.id,
        p.name,
        p.transfer_acct,
        p.favorite,
        p.learn_categories,
        p.tombstone,
        -- Haversine formula to calculate distance
        ((6371 * acos(
          MIN(1, MAX(-1,
            cos(radians(?)) * cos(radians(pl.latitude)) *
            cos(radians(pl.longitude) - radians(?)) +
            sin(radians(?)) * sin(radians(pl.latitude))
          ))
        ))) * 1000 as distance,
        -- Rank locations by distance for each payee
        ROW_NUMBER() OVER (PARTITION BY pl.payee_id ORDER BY (
          (6371 * acos(
            MIN(1, MAX(-1,
              cos(radians(?)) * cos(radians(pl.latitude)) *
              cos(radians(pl.longitude) - radians(?)) +
              sin(radians(?)) * sin(radians(pl.latitude))
            ))
          )) * 1000
        )) as distance_rank
      FROM payee_locations pl
      JOIN payees p ON pl.payee_id = p.id
      WHERE p.tombstone IS NOT 1
        AND pl.tombstone IS NOT 1
        -- Filter by distance using Haversine formula
        AND (6371 * acos(
          MIN(1, MAX(-1,
            cos(radians(?)) * cos(radians(pl.latitude)) *
            cos(radians(pl.longitude) - radians(?)) +
            sin(radians(?)) * sin(radians(pl.latitude))
          ))
        )) * 1000 <= ?
    )
    SELECT
      location_id,
      payee_id,
      latitude,
      longitude,
      created_at,
      id,
      name,
      transfer_acct,
      favorite,
      learn_categories,
      tombstone,
      distance
    FROM payee_distances
    WHERE distance_rank = 1
    ORDER BY distance ASC
    LIMIT 10
  `;

  const results = db.runQuery<NearbyPayeeQueryResult>(
    query,
    [
      latitude,
      longitude,
      latitude, // For first distance calculation in SELECT
      latitude,
      longitude,
      latitude, // For ROW_NUMBER() ordering
      latitude,
      longitude,
      latitude, // For WHERE distance filter
      maxDistance,
    ],
    true,
  );

  // Transform results to expected format
  const nearbyPayees: NearbyPayeeEntity[] = results.map(row => {
    const payee = payeeModel.fromDb({
      id: row.id,
      name: row.name,
      transfer_acct: row.transfer_acct,
      favorite: row.favorite,
      learn_categories: row.learn_categories,
      tombstone: row.tombstone,
    });

    return {
      payee,
      location: {
        id: row.location_id,
        payee_id: row.payee_id,
        latitude: row.latitude,
        longitude: row.longitude,
        created_at: row.created_at,
        distance: row.distance,
      },
    };
  });

  return nearbyPayees;
}
