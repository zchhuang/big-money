import { createHash, randomUUID } from 'node:crypto';

import type {
  FinancialAccount,
  Money,
  Source,
  SourceBatch,
  SourceRejection,
} from '#financial/models';
import { validateMoney } from '#financial/money';
import { identifier, isCalendarDate, stable } from '#financial/validation';

import { ACTIVITY_TYPES } from './models';
import type {
  Activity,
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
import { validatePrice, validateQuantity } from './numbers';
import type { PortfolioRepository } from './repository';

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
function validateSecurity(security: SourceSecurity) {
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
  if (batch.activity && !Array.isArray(batch.activity.records)) {
    throw new Error('invalid-financial-batch');
  }
  if (batch.activity) {
    const { from, to } = batch.activity.window;
    if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) {
      throw new Error('invalid-financial-date');
    }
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
    const { externalId, ...content } = security;
    const digest = digestOf(content);
    const alias = repository.securityAlias(source, externalId);
    const outcome = compare(alias, version, digest);
    if (outcome === 'stale') return 'stale';
    if (outcome === 'unchanged') {
      repository.confirmSecurity(source, externalId, version);
      return 'unchanged';
    }
    const value: Security = { id: alias?.id ?? randomUUID(), ...content };
    repository.writeSecurity(source, externalId, value, version, digest);
    return alias ? 'updated' : 'created';
  }

  function ingestHoldings(
    batch: SourceBatch,
    accounts: ReadonlyMap<string, FinancialAccount>,
    holdings: SourceHoldings,
  ) {
    const { source, version, observedAt } = batch;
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
      const taxLots = [...rest.taxLots].sort((a, b) =>
        stable(a) < stable(b) ? -1 : stable(a) > stable(b) ? 1 : 0,
      );
      return { securityId: id, ...rest, taxLots };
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
    const value: Activity = {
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
        activity: { created: 0, updated: 0, unchanged: 0, stale: 0 },
      };
      for (const security of batch.securities ?? []) {
        const outcome = attempt('security', security.externalId, () =>
          ingestSecurity(batch.source, batch.version, security),
        );
        if (outcome) summary.securities[outcome]++;
      }
      // Two position sets for one account cannot both be its full set, so
      // neither is stored.
      const listings = new Map<string, number>();
      for (const { sourceAccountId } of batch.holdings ?? []) {
        listings.set(sourceAccountId, (listings.get(sourceAccountId) ?? 0) + 1);
      }
      for (const holdings of batch.holdings ?? []) {
        const outcome = attempt('holding', holdings.sourceAccountId, () => {
          if ((listings.get(holdings.sourceAccountId) ?? 0) > 1) {
            throw new Error('financial-duplicate-holdings');
          }
          return ingestHoldings(batch, accounts, holdings);
        });
        if (outcome) summary.snapshots[outcome]++;
      }
      if (batch.activity) {
        const { window, records } = batch.activity;
        for (const record of records) {
          const outcome = attempt('activity', record.externalId, () =>
            ingestActivity(batch, accounts, window, record),
          );
          if (outcome) summary.activity[outcome]++;
        }
      }
      return summary;
    },
    // Reads, for the financial service to expose as they are.
    reads: {
      securities: (): Security[] => repository.securities(),
      // Every snapshot of the account, oldest first.
      holdingHistory: (accountId: string): HoldingSnapshot[] => {
        requireAccount(accountId);
        return repository.snapshots(accountId);
      },
      latestHoldings: (accountId: string): HoldingSnapshot | null => {
        requireAccount(accountId);
        return repository.snapshots(accountId).at(-1) ?? null;
      },
      // By date.
      activity: (accountId: string): Activity[] => {
        requireAccount(accountId);
        return repository.activity(accountId);
      },
    },
  };
}
