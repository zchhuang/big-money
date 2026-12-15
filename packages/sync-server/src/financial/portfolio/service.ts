import { createHash, randomUUID } from 'node:crypto';

import type {
  FinancialAccount,
  Money,
  Source,
  SourceBatch,
  SourceRejection,
} from '#financial/models';
import { validateMoney } from '#financial/money';
import {
  identifier,
  isCalendarDate,
  stable,
  validateTimestamp,
} from '#financial/validation';

import { ACTIVITY_TYPES } from './models';
import type {
  Activity,
  DailyClose,
  HoldingSnapshot,
  PortfolioSummary,
  Position,
  Security,
  SourceActivity,
  SourceActivityWindow,
  SourceHoldings,
  SourcePosition,
  SourceSecurity,
} from './models';
import {
  normalizePrice,
  normalizeQuantity,
  validatePrice,
  validateQuantity,
} from './numbers';
import type { PortfolioRepository } from './repository';
import { currentSnapshot } from './selection';

type Attempt = <T>(
  kind: SourceRejection['kind'],
  externalId: string,
  operation: () => T,
) => T | undefined;

function digestOf(value: unknown) {
  return createHash('sha256').update(stable(value)).digest('hex');
}
function optionalText(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && value.length <= 500);
}
function optionalDate(value: unknown) {
  if (value !== null && !isCalendarDate(value)) {
    throw new Error('invalid-financial-date');
  }
}
function optionalMoney(value: Money | null) {
  if (value !== null) validateMoney(value);
}
function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
// The ID a record reports under; one that is not even an object reports as
// malformed.
function reportedId(value: unknown, key: string) {
  if (isObject(value)) {
    const id: unknown = (value as Record<string, unknown>)[key];
    if (typeof id === 'string') return id;
  }
  return '(malformed)';
}
function validateSecurity(security: SourceSecurity) {
  if (!isObject(security)) throw new Error('invalid-financial-security');
  identifier(security.externalId);
  if (
    !optionalText(security.name) ||
    !optionalText(security.ticker) ||
    !optionalText(security.figi) ||
    !optionalText(security.subtype) ||
    typeof security.type !== 'string' ||
    !security.type ||
    security.type.length > 500 ||
    typeof security.isCashEquivalent !== 'boolean'
  ) {
    throw new Error('invalid-financial-security');
  }
  if (security.closePrice !== null) validatePrice(security.closePrice);
  optionalDate(security.closePriceAsOf);
}
function validatePosition(position: SourcePosition) {
  if (!isObject(position)) throw new Error('invalid-financial-position');
  identifier(position.securityExternalId);
  if (position.side !== 'long' && position.side !== 'short') {
    throw new Error('invalid-financial-position');
  }
  // The side carries the direction, so the quantity is a magnitude.
  validateQuantity(position.quantity);
  if (position.quantity.units.startsWith('-')) {
    throw new Error('invalid-financial-quantity');
  }
  if (position.price !== null) validatePrice(position.price);
  optionalDate(position.priceAsOf);
  optionalMoney(position.value);
  optionalMoney(position.costBasis);
  if (!Array.isArray(position.taxLots)) {
    throw new Error('invalid-financial-position');
  }
  for (const lot of position.taxLots) {
    if (!isObject(lot)) throw new Error('invalid-financial-position');
    validateQuantity(lot.quantity);
    if (lot.quantity.units.startsWith('-')) {
      throw new Error('invalid-financial-quantity');
    }
    optionalMoney(lot.costBasis);
    optionalDate(lot.purchasedOn);
  }
}
function validateActivity(
  activity: SourceActivity,
  window: SourceActivityWindow['window'],
) {
  if (!isObject(activity)) throw new Error('invalid-financial-activity');
  identifier(activity.externalId);
  identifier(activity.sourceAccountId);
  if (activity.securityExternalId !== null) {
    identifier(activity.securityExternalId);
  }
  if (!isCalendarDate(activity.date)) throw new Error('invalid-financial-date');
  if (activity.date < window.from || activity.date > window.to) {
    throw new Error('financial-activity-outside-window');
  }
  if (
    !ACTIVITY_TYPES.includes(activity.type) ||
    !optionalText(activity.subtype) ||
    typeof activity.description !== 'string'
  ) {
    throw new Error('invalid-financial-activity');
  }
  validateQuantity(activity.quantity);
  if (activity.price !== null) validatePrice(activity.price);
  validateMoney(activity.amount);
  optionalMoney(activity.fees);
}
// Checked before a batch writes anything: a malformed window fails it whole.
export function validatePortfolioBatch(batch: SourceBatch) {
  for (const part of [batch.securities, batch.holdings]) {
    if (part !== undefined && !Array.isArray(part)) {
      throw new Error('invalid-financial-batch');
    }
  }
  if (
    batch.activity !== undefined &&
    (!isObject(batch.activity) ||
      !isObject(batch.activity.window) ||
      !Array.isArray(batch.activity.records))
  ) {
    throw new Error('invalid-financial-batch');
  }
  if (batch.activity) {
    const { from, to } = batch.activity.window;
    if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) {
      throw new Error('invalid-financial-date');
    }
    validateTimestamp(batch.activity.readAt);
  }
}
// How a record a source sent again compares with what the store holds:
// identical content is unchanged whatever its version; different content is
// newer, older (stale), or a conflict when the store holds that same version.
function compare(
  stored: { version: number; digest: string } | undefined,
  version: number,
  digest: string,
) {
  if (!stored) return 'new';
  if (stored.digest === digest) return 'unchanged';
  if (version < stored.version) return 'stale';
  if (version === stored.version) {
    throw new Error('financial-source-version-conflict');
  }
  return 'changed';
}

// Portfolio rules for the investment part of a source batch. Holdings and
// activity never become budget rows (docs/big-money/FINANCIAL_DATA.md,
// Portfolio).
export function createPortfolioService(
  repository: PortfolioRepository,
  account: (id: string) => FinancialAccount,
) {
  function investmentAccount(
    accounts: ReadonlyMap<string, FinancialAccount>,
    sourceAccountId: string,
  ) {
    const acct = accounts.get(sourceAccountId);
    if (!acct) throw new Error('financial-source-account-unavailable');
    if (acct.type !== 'investment') {
      throw new Error('financial-portfolio-account-not-investment');
    }
    return acct;
  }
  // Another profile's account reads as unknown, never as empty.
  function requireAccount(accountId: string) {
    identifier(accountId);
    account(accountId);
  }
  function securityId(source: Source, externalId: string | null) {
    if (externalId === null) return null;
    const alias = repository.securityAlias(source, externalId);
    if (!alias) throw new Error('financial-security-unknown');
    return alias.id;
  }

  function ingestSecurity(
    source: Source,
    version: number,
    security: SourceSecurity,
  ) {
    validateSecurity(security);
    const { externalId, ...fields } = security;
    // Stored at its smallest scale, so the same price compares equal.
    const content = {
      ...fields,
      closePrice: fields.closePrice && normalizePrice(fields.closePrice),
    };
    const digest = digestOf(content);
    const alias = repository.securityAlias(source, externalId);
    const outcome = compare(alias, version, digest);
    const id = alias?.id ?? randomUUID();
    if (outcome === 'unchanged') {
      repository.confirmSecurity(source, externalId, version);
    } else if (outcome !== 'stale') {
      const value: Security = { id, ...content };
      repository.writeSecurity(source, externalId, value, version, digest);
    }
    // Kept whatever the outcome: an unchanged security's close may not be
    // recorded yet, and a stale read may hold a day no other read has. A
    // close without a date belongs to no day.
    const { closePrice: price, closePriceAsOf: day } = content;
    if (price && day) {
      repository.saveClosePrice({ securityId: id, day, price }, version);
    }
    if (outcome === 'stale' || outcome === 'unchanged') return outcome;
    return alias ? 'updated' : 'created';
  }

  function ingestHoldings(
    batch: SourceBatch,
    accounts: ReadonlyMap<string, FinancialAccount>,
    holdings: SourceHoldings,
  ) {
    const { source, version, observedAt } = batch;
    if (!isObject(holdings)) throw new Error('invalid-financial-holdings');
    identifier(holdings.sourceAccountId);
    const acct = investmentAccount(accounts, holdings.sourceAccountId);
    if (!Array.isArray(holdings.positions)) {
      throw new Error('invalid-financial-position');
    }
    const seen = new Set<string>();
    const positions: Position[] = holdings.positions.map(position => {
      validatePosition(position);
      const { securityExternalId, ...rest } = position;
      const id = securityId(source, securityExternalId);
      if (id === null) throw new Error('financial-security-unknown');
      const key = `${id}:${position.side}`;
      if (seen.has(key)) throw new Error('financial-duplicate-position');
      seen.add(key);
      // Nor does the order of tax lots.
      const taxLots = rest.taxLots
        .map(lot => ({ ...lot, quantity: normalizeQuantity(lot.quantity) }))
        .sort((a, b) =>
          stable(a) < stable(b) ? -1 : stable(a) > stable(b) ? 1 : 0,
        );
      return {
        securityId: id,
        ...rest,
        quantity: normalizeQuantity(rest.quantity),
        price: rest.price && normalizePrice(rest.price),
        taxLots,
      };
    });
    // The order a source lists positions in carries no meaning.
    positions.sort((a, b) =>
      a.securityId === b.securityId
        ? a.side.localeCompare(b.side)
        : a.securityId < b.securityId
          ? -1
          : 1,
    );
    const digest = digestOf(positions);
    const latest = repository.latestSnapshot(acct.id, source);
    const outcome = compare(latest, version, digest);
    if (outcome === 'stale') return 'stale';
    if (outcome === 'unchanged' && latest) {
      repository.confirmSnapshot(latest.id, version, observedAt);
      return 'unchanged';
    }
    const snapshot: HoldingSnapshot = {
      id: randomUUID(),
      accountId: acct.id,
      source,
      version,
      observedAt,
      confirmedVersion: version,
      confirmedAt: observedAt,
      positions,
    };
    repository.insertSnapshot(snapshot, source, digest);
    return 'written';
  }

  function ingestActivity(
    batch: SourceBatch,
    accounts: ReadonlyMap<string, FinancialAccount>,
    window: SourceActivityWindow['window'],
    record: SourceActivity,
  ) {
    const { source, version } = batch;
    validateActivity(record, window);
    const acct = investmentAccount(accounts, record.sourceAccountId);
    const {
      externalId,
      sourceAccountId: _sourceAccountId,
      securityExternalId,
      ...rest
    } = record;
    const content = {
      ...rest,
      quantity: normalizeQuantity(rest.quantity),
      price: rest.price && normalizePrice(rest.price),
      accountId: acct.id,
      securityId: securityId(source, securityExternalId),
    };
    const digest = digestOf(content);
    const alias = repository.activityAlias(source, externalId);
    const outcome = compare(alias, version, digest);
    if (outcome === 'stale') return 'stale';
    if (outcome === 'unchanged') {
      repository.confirmActivity(source, externalId, version);
      return 'unchanged';
    }
    const value: Omit<Activity, 'missing'> = {
      id: alias?.id ?? randomUUID(),
      ...content,
      version,
      source,
    };
    repository.writeActivity(source, externalId, value, digest);
    return alias ? 'updated' : 'created';
  }

  return {
    // Runs inside the batch's transaction, after its accounts are registered.
    ingest(
      batch: SourceBatch,
      accounts: ReadonlyMap<string, FinancialAccount>,
      attempt: Attempt,
    ): PortfolioSummary | undefined {
      if (!batch.securities && !batch.holdings && !batch.activity) {
        return undefined;
      }
      const summary: PortfolioSummary = {
        securities: { created: 0, updated: 0, unchanged: 0, stale: 0 },
        snapshots: { written: 0, unchanged: 0, stale: 0 },
        activity: {
          created: 0,
          updated: 0,
          unchanged: 0,
          stale: 0,
          missing: 0,
        },
      };
      for (const security of batch.securities ?? []) {
        const outcome = attempt(
          'security',
          reportedId(security, 'externalId'),
          () => ingestSecurity(batch.source, batch.version, security),
        );
        if (outcome) summary.securities[outcome]++;
      }
      // Two position sets for one account cannot both be its full set, so
      // neither is stored.
      const listings = new Map<string, number>();
      for (const holdings of batch.holdings ?? []) {
        const id = reportedId(holdings, 'sourceAccountId');
        listings.set(id, (listings.get(id) ?? 0) + 1);
      }
      for (const holdings of batch.holdings ?? []) {
        const id = reportedId(holdings, 'sourceAccountId');
        const outcome = attempt('holding', id, () => {
          if (id !== '(malformed)' && (listings.get(id) ?? 0) > 1) {
            throw new Error('financial-duplicate-holdings');
          }
          return ingestHoldings(batch, accounts, holdings);
        });
        if (outcome) summary.snapshots[outcome]++;
      }
      if (batch.activity) {
        const { window, readAt, records } = batch.activity;
        // Records this read named, kept or not: one it rejected is still at
        // the source, so it is never taken as missing.
        const seen = new Set(
          batch.rejected
            .filter(rejection => rejection.kind === 'activity')
            .map(rejection => rejection.externalId),
        );
        // Records already refused before the batch, and those refused here.
        const refusedOn = batch.rejected
          .filter(rejection => rejection.kind === 'activity')
          .map(({ date }) => (isCalendarDate(date) ? date : null));
        for (const record of records) {
          const id = reportedId(record, 'externalId');
          seen.add(id);
          const outcome = attempt('activity', id, () =>
            ingestActivity(batch, accounts, window, record),
          );
          if (outcome) {
            summary.activity[outcome]++;
          } else {
            refusedOn.push(isCalendarDate(record?.date) ? record.date : null);
          }
        }
        repository.saveActivityCoverage(
          { source: batch.source, ...window, readAt, refusedOn },
          batch.version,
        );
        summary.activity.missing = repository.markActivityMissing(
          batch.source,
          batch.version,
          batch.observedAt,
          window,
          seen,
        );
      }
      return summary;
    },
    // Reads, for the financial service to expose as they are.
    reads: {
      securities: (): Security[] => repository.securities(),
      // Each security's close on each day one was dated. A day without one is
      // unknown, not unchanged.
      closePrices: (): DailyClose[] => repository.closePrices(),
      // Every snapshot of the account: each source's series together,
      // oldest first.
      holdingHistory: (accountId: string): HoldingSnapshot[] => {
        requireAccount(accountId);
        return repository.snapshots(accountId);
      },
      // The snapshot current now, by the rule the value history uses
      // (selection.ts).
      latestHoldings: (accountId: string): HoldingSnapshot | null => {
        requireAccount(accountId);
        return currentSnapshot(repository.snapshots(accountId));
      },
      // By date.
      activity: (accountId: string): Activity[] => {
        requireAccount(accountId);
        return repository.activity(accountId);
      },
    },
  };
}
