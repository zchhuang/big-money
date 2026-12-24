import { createHash, randomUUID } from 'node:crypto';

import type {
  FinancialAccountListEntity,
  LedgerAcknowledgement,
  LedgerPlanTransferSide,
  MappingPreview,
  PlannedTransaction,
  PortfolioAccountDetail,
  PortfolioHolding,
  PortfolioHoldingDetail,
  PortfolioHoldings,
  PortfolioOverview,
  RefundDecision,
  TransferDecision,
} from '@actual-app/core/types/models';

import type {
  AccountBalance,
  AccountDefinition,
  AccountEntry,
  AdoptedRow,
  DailyBalance,
  FinancialAccount,
  FinancialTransaction,
  IngestionResult,
  MappingSnapshot,
  Observation,
  Source,
  SourceBatch,
  SourceIngestionSummary,
  SourceRejection,
  StoredAccountBalance,
} from './models';
import { validateCurrency, validateMoney } from './money';
import { activityList } from './portfolio/activity';
import {
  atNewestPrice,
  closesBySecurity,
  dayChangeOf,
  isSplitSuspected,
  pricedOn,
  splitsByHolding,
} from './portfolio/day-change';
import { withDerivedBasis } from './portfolio/derived-basis';
import { accountHistory, portfolioHistory } from './portfolio/history';
import {
  holdingCloses,
  holdingHistory,
  positionLots,
} from './portfolio/holding';
import { matchHoldings } from './portfolio/matching';
import type { HoldingSnapshot, Security } from './portfolio/models';
import { portfolioTotals, summarizeAccount } from './portfolio/overview';
import type { AccountInputs } from './portfolio/overview';
import type { BrokerTotal } from './portfolio/reconciliation';
import type { PortfolioRepository } from './portfolio/repository';
import {
  createPortfolioService,
  validatePortfolioBatch,
} from './portfolio/service';
import { dailyValues, trackingRows } from './portfolio/tracking';
import { largestFirst, valueHistory } from './portfolio/valuation';
import { buildLedgerProjection, valuationKey } from './projection';
import type { Tracking } from './projection';
import type { RefundRepository } from './refunds/repository';
import { createRefundService, undoOfPick } from './refunds/service';
import { findRelinked } from './relinked';
import type { FinancialRepository } from './repository';
import type { TransferRepository } from './transfers/repository';
import { createTransferService } from './transfers/service';
import {
  identifier,
  isCalendarDate,
  stable,
  validateSource,
  validateTimestamp,
  validateVersion,
} from './validation';

// Thrown to roll back a preview's mapping; never leaves the service.
const ROLLBACK = Symbol('preview-rollback');

function validateObservation(observation: Observation) {
  identifier(observation.externalId);
  identifier(observation.accountId);
  identifier(observation.sourceAccountId);
  validateVersion(observation.version);
  if (!isCalendarDate(observation.date)) {
    throw new Error('invalid-financial-date');
  }
  if (typeof observation.observedAt !== 'string') {
    throw new Error('invalid-financial-timestamp');
  }
  if (observation.replacesExternalId === observation.externalId) {
    throw new Error('financial-pending-link-conflict');
  }
  for (const value of [observation.observedAt, observation.bookedAt]) {
    if (value !== undefined) validateTimestamp(value);
  }
  if (
    !['pending', 'posted', 'removed'].includes(observation.status) ||
    !['verified', 'unverified'].includes(observation.verification) ||
    typeof observation.description !== 'string'
  ) {
    throw new Error('invalid-financial-observation');
  }
  if (observation.replacesExternalId) {
    identifier(observation.replacesExternalId);
  }
  validateMoney(observation.amount);
  if (
    observation.transferHint !== undefined &&
    typeof observation.transferHint !== 'boolean'
  ) {
    throw new Error('invalid-financial-transfer-hint');
  }
  if (
    observation.refundHint !== undefined &&
    typeof observation.refundHint !== 'boolean'
  ) {
    throw new Error('invalid-financial-refund-hint');
  }
  if (observation.counterparty !== undefined) {
    const { name, kind, entityId } = observation.counterparty;
    if (
      typeof name !== 'string' ||
      name.trim() === '' ||
      (kind !== 'merchant' && kind !== 'person') ||
      (entityId !== undefined && (typeof entityId !== 'string' || !entityId))
    ) {
      throw new Error('invalid-financial-counterparty');
    }
  }
}

// Errors the service raises about the data it was given, as opposed to
// storage or programming failures. Only these become per-record rejections.
export function isFinancialDataError(error: unknown): error is Error {
  return error instanceof Error && /^(invalid-)?financial-/.test(error.message);
}
// What a source said about a transaction, without when or in which batch it
// said it, or the raw document it came from.
function sourceContent(observation: Observation) {
  const {
    version: _version,
    observedAt: _observedAt,
    raw: _raw,
    ...content
  } = observation;
  return stable(content);
}
function removalOf(
  current: FinancialTransaction,
  version: number,
  observedAt: string,
): Observation {
  const {
    id: _id,
    source: _source,
    settlement: _settlement,
    ...data
  } = current;
  return {
    ...data,
    version,
    observedAt,
    status: 'removed',
    raw: { removedAtSource: true },
  };
}

// One balance per account: an account seen through several connections
// takes the one its source updated last.
function latestBalances(balances: readonly StoredAccountBalance[]) {
  const latest = new Map<string, AccountBalance>();
  for (const { accountId, current, asOf } of balances) {
    const known = latest.get(accountId);
    if (!known || Date.parse(asOf) > Date.parse(known.asOf)) {
      latest.set(accountId, { current, asOf });
    }
  }
  return latest;
}
// One balance per account and day, by the same rule. Rows come sorted by
// account and day.
function oneBalancePerDay(rows: readonly DailyBalance[]) {
  const result: DailyBalance[] = [];
  for (const row of rows) {
    const known = result.at(-1);
    if (known?.accountId !== row.accountId || known.day !== row.day) {
      result.push(row);
    } else if (Date.parse(row.asOf) > Date.parse(known.asOf)) {
      result[result.length - 1] = row;
    }
  }
  return result;
}
// The account among `mapped` that `me` looks like: the same fingerprint
// through another connection (a Plaid Item linked again), unless the owner
// said the two are different accounts. Two accounts of one connection (cards
// of one login that report the same mask) never count as one.
// Whether a connection's latest batch left an account out: the source no
// longer reports it there (it may have been given a new ID).
type IsGone = (
  accountId: string,
  connection: FinancialAccount['connections'][number],
) => boolean;
function twinsAmong(
  me: AccountEntry,
  mapped: readonly AccountEntry[],
  isGone: IsGone,
) {
  const fingerprint = me.definition.fingerprint;
  if (fingerprint === undefined) return [];
  return mapped
    .filter(
      other =>
        other.account.id !== me.account.id &&
        other.definition.fingerprint === fingerprint &&
        // Two accounts one connection still reports are two accounts; one
        // it stopped reporting may be the same account under a new ID.
        sharedConnections(other.account, me.account).every(c =>
          isGone(other.account.id, c),
        ) &&
        !(me.definition.distinctFrom ?? []).includes(other.account.id) &&
        !(other.definition.distinctFrom ?? []).includes(me.account.id),
    )
    .map(other => other.account.id);
}
// A start date: a calendar day or null (all history); left out only to undo
// a replacement, which puts the old one back.
function validStartDate(
  importStartDate: string | null | undefined,
  replaces: string | undefined,
) {
  if (importStartDate === undefined) {
    if (replaces === undefined) throw new Error('invalid-financial-date');
    return;
  }
  if (importStartDate !== null && !isCalendarDate(importStartDate)) {
    throw new Error('invalid-financial-date');
  }
}
// The connections two accounts share (siblings of one login).
function sharedConnections(a: FinancialAccount, b: FinancialAccount) {
  return a.connections.filter(c =>
    b.connections.some(
      d => d.provider === c.provider && d.connectionId === c.connectionId,
    ),
  );
}
/**
 * The broker total to check a holdings snapshot with. Only a total read in
 * the same batch as the holdings, by their own connection, says what the
 * account held at that read (`readWithHoldings`): its version is within
 * the batches that read the snapshot. Otherwise the latest total of the
 * snapshot's connection, else of any, is given but not checked.
 */
function brokerTotalFor(
  balances: readonly StoredAccountBalance[],
  snapshot: HoldingSnapshot | null,
): BrokerTotal | undefined {
  if (!snapshot || balances.length === 0) return undefined;
  const own = balances.filter(
    b =>
      b.source.provider === snapshot.source.provider &&
      b.source.connectionId === snapshot.source.connectionId,
  );
  const [latest] = [...(own.length > 0 ? own : balances)].sort(
    (x, y) => Date.parse(y.asOf) - Date.parse(x.asOf),
  );
  const readWithHoldings =
    own.includes(latest) &&
    latest.version >= snapshot.version &&
    latest.version <= snapshot.confirmedVersion;
  return { current: latest.current, asOf: latest.asOf, readWithHoldings };
}

// Above this many row links, a replacement's undo keeps only the old start
// date: the snapshot is sealed with the account's definition (about 190
// bytes a link) and sealed again on each refresh until the first sync
// write, so 20,000 links is about 4 MB at most.
const SNAPSHOT_LINK_LIMIT = 20_000;

export type FinancialServiceOptions = {
  /** For tests: the replacement snapshot's link limit. */
  snapshotLinkLimit?: number;
  /**
   * Whether a connection still exists, which the connector knows. Left out,
   * every one counts as working, so no account is ever called superseded.
   */
  isConnected?: (connection: Source) => boolean;
};

export function createFinancialService(
  repository: FinancialRepository,
  portfolioRepository: PortfolioRepository,
  transferRepository: TransferRepository,
  refundRepository: RefundRepository,
  {
    snapshotLinkLimit = SNAPSHOT_LINK_LIMIT,
    isConnected = () => true,
  }: FinancialServiceOptions = {},
) {
  // Whether a replacement's undo can keep this mapping whole.
  function keepsSnapshot(mapping: MappingSnapshot) {
    return mapping.transactions.length <= snapshotLinkLimit;
  }
  const transfers = createTransferService(repository, transferRepository);
  const refunds = createRefundService(repository, refundRepository);
  // Transfers first, leaving rows a linked refund holds; then refunds,
  // leaving rows in a live transfer (decision 7). Run after every ingestion.
  function detectMatches() {
    transfers.detect(refunds.linkedRows());
    refunds.detect(transfers.liveRows());
  }
  // An active budget of this profile; the router checked it too.
  function activeBudget(fileId: string) {
    identifier(fileId);
    if (!repository.holdsBudget(fileId)) {
      throw new Error('financial-budget-not-active');
    }
  }
  function requireInBudget(value: FinancialTransaction, fileId: string) {
    const acct = account(value.accountId, fileId);
    if (!acct.actualAccountId) {
      throw new Error('financial-transaction-not-in-budget');
    }
  }
  function account(id: string, fileId: string | null = null): FinancialAccount {
    const result = repository.account(id, fileId);
    if (!result) throw new Error('financial-account-not-found');
    return result;
  }
  function transaction(id: string, fileId: string | null = null) {
    const result = repository.transactionRecord(id, fileId);
    if (!result) throw new Error('financial-transaction-not-found');
    return result;
  }
  // In one budget: one canonical transaction per budget row, and one budget
  // row per canonical transaction; repeating the same pair is harmless.
  function acknowledgeTransaction(
    fileId: string,
    id: string,
    actualTransactionId: string,
  ) {
    identifier(id);
    identifier(actualTransactionId);
    const existing = transaction(id, fileId);
    const holder = repository.transactionForActual(fileId, actualTransactionId);
    if (
      (existing.actualTransactionId &&
        existing.actualTransactionId !== actualTransactionId) ||
      (holder && holder !== id) ||
      repository.openingForActual(fileId, actualTransactionId) ||
      portfolioRepository.valuationForActual(fileId, actualTransactionId)
    ) {
      throw new Error('financial-transaction-already-mapped');
    }
    repository.mapTransaction(fileId, id, actualTransactionId);
    // Whether this recorded a pair, rather than acknowledging one again.
    return existing.actualTransactionId !== actualTransactionId;
  }
  // The budget row holding an account's opening. One row per opening, and a
  // row holds one opening or one transaction, never both.
  function acknowledgeOpening(
    fileId: string,
    id: string,
    actualTransactionId: string,
  ) {
    identifier(id);
    identifier(actualTransactionId);
    if (account(id, fileId).actualAccountId === null) {
      throw new Error('financial-account-not-mapped');
    }
    const existing = repository.openingRows(fileId).get(id);
    const holder = repository.openingForActual(fileId, actualTransactionId);
    if (
      (existing && existing !== actualTransactionId) ||
      (holder && holder !== id) ||
      repository.transactionForActual(fileId, actualTransactionId) ||
      portfolioRepository.valuationForActual(fileId, actualTransactionId)
    ) {
      throw new Error('financial-transaction-already-mapped');
    }
    repository.acknowledgeOpening(fileId, id, actualTransactionId);
    return existing !== actualTransactionId;
  }
  // The budget row holding one month's valuation row of an investment
  // account mapped in this budget (W5.1). A row holds one valuation, and
  // nothing else; repeating the same pair is harmless.
  function acknowledgeValuation(
    fileId: string,
    id: string,
    month: string,
    actualTransactionId: string,
  ) {
    identifier(id);
    identifier(actualTransactionId);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new Error('invalid-acknowledgement');
    }
    const acct = account(id, fileId);
    if (acct.actualAccountId === null) {
      throw new Error('financial-account-not-mapped');
    }
    if (acct.type !== 'investment') {
      throw new Error('financial-portfolio-account-not-investment');
    }
    const existing = portfolioRepository
      .valuationRows(fileId)
      .get(valuationKey(id, month));
    if (existing === actualTransactionId) return;
    if (
      existing ||
      portfolioRepository.valuationForActual(fileId, actualTransactionId) ||
      repository.openingForActual(fileId, actualTransactionId) ||
      repository.transactionForActual(fileId, actualTransactionId)
    ) {
      throw new Error('financial-transaction-already-mapped');
    }
    portfolioRepository.acknowledgeValuation(
      fileId,
      id,
      month,
      actualTransactionId,
    );
  }
  // Each mapped investment account's tracking rows, from its value history.
  function trackingOf(accounts: Iterable<FinancialAccount>) {
    const result = new Map<string, Tracking>();
    let securities: ReadonlyMap<string, Security> | null = null;
    for (const acct of accounts) {
      if (acct.type !== 'investment' || acct.actualAccountId === null) {
        continue;
      }
      const latest = portfolio.reads.latestHoldings(acct.id);
      if (!latest) continue;
      securities ??= securityMap();
      const rows = trackingRows(
        valueHistory(
          portfolioRepository.snapshots(acct.id),
          securities,
          acct.currency,
        ),
      );
      if (rows) result.set(acct.id, { rows, asOf: latest.confirmedAt });
    }
    return result;
  }
  function writeAlias(source: Source, externalId: string, id: string) {
    const previous = repository.transactionSource(source, externalId);
    if (previous && previous !== id) {
      throw new Error('financial-source-conflict');
    }
    repository.insertTransactionSource(source, externalId, id);
  }
  function ingestObservation(
    source: Source,
    observation: Observation,
  ): IngestionResult {
    validateObservation(observation);
    const acct = account(observation.accountId);
    if (
      repository.accountSource(source, observation.sourceAccountId) !==
      observation.accountId
    ) {
      throw new Error('financial-source-account-not-mapped');
    }
    if (acct.type === 'investment') {
      throw new Error('financial-investment-requires-product-model');
    }
    if (
      acct.currency.code !== observation.amount.code ||
      acct.currency.scale !== observation.amount.scale
    ) {
      throw new Error('financial-account-currency-mismatch');
    }
    // Receipt time may change on retry; source content and version may not.
    const { observedAt: _observedAt, ...content } = observation;
    const digest = createHash('sha256').update(stable(content)).digest('hex');
    const old = repository.observationVersion(
      source,
      observation.externalId,
      observation.version,
    );
    if (old) {
      if (old.digest !== digest) {
        throw new Error('financial-source-version-conflict');
      }
      return {
        externalId: observation.externalId,
        id: old.transactionId,
        outcome: 'unchanged',
      };
    }
    // A later read that repeats what the source last said changes nothing,
    // even when only the raw document differs.
    const latest = repository.latestObservation(source, observation.externalId);
    if (
      latest &&
      latest.value.version < observation.version &&
      sourceContent(latest.value) === sourceContent(observation)
    ) {
      return {
        externalId: observation.externalId,
        id: latest.transactionId,
        outcome: 'unchanged',
      };
    }
    const direct = repository.transactionSource(source, observation.externalId);
    const replaced = observation.replacesExternalId
      ? repository.transactionSource(source, observation.replacesExternalId)
      : undefined;
    if (direct && replaced && direct !== replaced) {
      throw new Error('financial-pending-link-conflict');
    }
    const id = direct ?? replaced ?? randomUUID();
    const current = direct || replaced ? transaction(id).value : null;
    if (current && current.accountId !== observation.accountId) {
      throw new Error('financial-transaction-account-conflict');
    }
    let outcome: IngestionResult['outcome'] = current ? 'updated' : 'created';
    if (current && observation.version < current.version) {
      outcome = 'stale';
    } else if (
      current &&
      observation.externalId !== current.externalId &&
      !observation.replacesExternalId
    ) {
      outcome = 'superseded';
    } else if (
      current &&
      current.settlement === 'posted' &&
      observation.status === 'pending'
    ) {
      outcome = 'superseded';
    } else if (replaced && !direct && current?.settlement !== 'pending') {
      throw new Error('financial-pending-link-conflict');
    } else if (
      current &&
      observation.version === current.version &&
      !(
        replaced &&
        current.settlement === 'pending' &&
        observation.status === 'posted'
      )
    ) {
      throw new Error('financial-source-version-conflict');
    }
    if (outcome === 'created' || outcome === 'updated') {
      const { raw: _raw, replacesExternalId: _replaces, ...data } = observation;
      const value: FinancialTransaction = {
        ...data,
        id,
        source,
        settlement:
          observation.status === 'removed'
            ? (current?.settlement ?? 'posted')
            : observation.status,
      };
      repository.saveTransaction(value);
      // A transaction the source brings back is live again, so a later
      // removal must be acknowledged anew.
      if (observation.status !== 'removed') {
        repository.clearRemovalAcknowledgement(id);
      }
    }
    writeAlias(source, observation.externalId, id);
    if (observation.replacesExternalId) {
      writeAlias(source, observation.replacesExternalId, id);
    }
    repository.insertObservation(source, observation, id, digest);
    return { externalId: observation.externalId, id, outcome };
  }
  function registerAccount(
    source: Source,
    externalId: string,
    definition: AccountDefinition,
    canonicalId?: string,
  ): FinancialAccount {
    validateSource(source);
    identifier(externalId);
    identifier(definition.name);
    if (definition.fingerprint !== undefined) {
      identifier(definition.fingerprint);
    }
    validateCurrency(definition.currency);
    if (
      ![
        'bank',
        'credit_card',
        'wallet',
        'loan',
        'investment',
        'other',
      ].includes(definition.type)
    ) {
      throw new Error('invalid-financial-account-type');
    }
    return repository.atomic(() => {
      const previous = repository.accountSource(source, externalId);
      if (previous && canonicalId && previous !== canonicalId) {
        throw new Error('financial-account-already-mapped');
      }
      const id = previous ?? canonicalId ?? randomUUID();
      if (previous || canonicalId) {
        // This account's own definition only: a refresh re-sends every
        // account, so nothing here reads the rest of the profile.
        const existing = repository.definition(id);
        if (
          existing.type !== definition.type ||
          existing.currency.code !== definition.currency.code ||
          existing.currency.scale !== definition.currency.scale
        ) {
          throw new Error('financial-account-definition-conflict');
        }
        // A source that now says which bank account it is (an account
        // stored before fingerprints, say) records it; one that cannot say
        // leaves the stored one.
        if (
          definition.fingerprint !== undefined &&
          existing.fingerprint !== definition.fingerprint
        ) {
          repository.updateDefinition(id, {
            ...existing,
            fingerprint: definition.fingerprint,
          });
        }
      } else {
        repository.insertAccount(id, definition);
      }
      repository.insertAccountSource(source, externalId, id);
      return account(id);
    });
  }
  function saveBalance(
    source: Source,
    acct: FinancialAccount,
    version: number,
    balance: AccountBalance | null,
  ) {
    if (balance === null) {
      repository.forgetBalance(source, acct.id, version);
      return;
    }
    validateMoney(balance.current);
    if (
      balance.current.code !== acct.currency.code ||
      balance.current.scale !== acct.currency.scale
    ) {
      throw new Error('financial-account-currency-mismatch');
    }
    if (typeof balance.asOf !== 'string') {
      throw new Error('invalid-financial-timestamp');
    }
    validateTimestamp(balance.asOf);
    repository.saveBalance(source, acct.id, version, balance);
    // An investment account's past is its holding snapshots: a second record
    // of the same days would count it twice.
    if (acct.type === 'investment') return;
    repository.saveDailyBalance(
      source,
      acct.id,
      new Date(balance.asOf).toISOString().slice(0, 10),
      version,
      balance,
    );
  }
  // One source batch in one transaction. A record the service refuses is
  // rolled back to its own savepoint and reported; the rest of the batch
  // still commits. Rejected records are never treated as removed.
  const portfolio = createPortfolioService(portfolioRepository, id =>
    account(id),
  );
  function securityMap(): ReadonlyMap<string, Security> {
    return new Map(
      portfolio.reads.securities().map(security => [security.id, security]),
    );
  }
  // What valuing each investment account needs from the store.
  // Each latest snapshot carries the cost its trades give where the broker
  // sends none (derived-basis.ts).
  function portfolioInputs(accounts: FinancialAccount[]): AccountInputs[] {
    const balances = repository.balances();
    const collections = repository.accountCollections();
    const { securities, closes, holdingIds } = holdingMatches();
    const coverage = portfolioRepository.activityCoverage();
    return accounts.map(acct => {
      const latest = portfolio.reads.latestHoldings(acct.id);
      const snapshot = latest && {
        ...latest,
        positions: withDerivedBasis(latest, {
          activity: portfolio.reads.activity(acct.id),
          coverage,
          securities,
          holdingIds,
          currency: acct.currency,
        }).map(position =>
          atNewestPrice(
            position,
            securities.get(position.securityId),
            closes,
            latest.observedAt,
          ),
        ),
      };
      return {
        account: acct,
        snapshot,
        broker: brokerTotalFor(
          balances.filter(b => b.accountId === acct.id),
          snapshot,
        ),
        collections: collections.get(acct.id) ?? [],
      };
    });
  }
  // The profile's securities, and which of them are one holding.
  function holdingMatches() {
    const stored = portfolio.reads.securities();
    const closes = closesBySecurity(portfolio.reads.closePrices());
    return {
      securities: new Map(stored.map(entry => [entry.id, entry])),
      closes,
      holdingIds: matchHoldings(stored, {
        connections: portfolioRepository.securityConnections(),
        currencies: new Map(
          [...closes].flatMap(([id, kept]) => {
            const latest = kept.at(-1);
            return latest ? [[id, latest.price.code] as const] : [];
          }),
        ),
      }),
    };
  }
  // The portfolio screens' figures for these accounts, each compared with the
  // closes and activity of the whole profile.
  function portfolioFigures(accounts: FinancialAccount[], now: Date) {
    const { securities, closes, holdingIds } = holdingMatches();
    const coverage = portfolioRepository.activityCoverage();
    const activity = new Map(
      repository
        .accounts(null)
        .filter(acct => acct.type === 'investment')
        .map(acct => [acct.id, portfolio.reads.activity(acct.id)]),
    );
    const splits = splitsByHolding([...activity.values()].flat(), holdingIds);
    const inputs = { closes, holdingIds, splits };
    return portfolioInputs(accounts).map(input => {
      const { account: acct, snapshot } = input;
      const { summary, valued } = summarizeAccount(input, securities, now);
      const snapshots = portfolioRepository.snapshots(acct.id);
      const reads = snapshot
        ? snapshots.filter(
            ({ source, version }) =>
              source.provider === snapshot.source.provider &&
              source.connectionId === snapshot.source.connectionId &&
              version <= snapshot.version,
          )
        : [];
      const positions = new Map(
        snapshot?.positions.map(entry => [
          `${entry.securityId}:${entry.side}`,
          entry,
        ]),
      );
      return {
        summary,
        holdings: (valued?.holdings ?? []).map((holding): PortfolioHolding => {
          const position = positions.get(
            `${holding.securityId}:${holding.side}`,
          );
          const security = securities.get(holding.securityId);
          const observedAt = snapshot?.observedAt;
          const change =
            snapshot && position && !holding.isCash
              ? dayChangeOf(
                  position,
                  securities,
                  acct.currency,
                  inputs,
                  coverage.find(
                    ({ source }) =>
                      source.provider === snapshot.source.provider &&
                      source.connectionId === snapshot.source.connectionId,
                  ),
                  reads,
                  activity.get(acct.id) ?? [],
                )
              : null;
          return {
            ...holding,
            holdingId: holdingIds.get(holding.securityId) ?? holding.securityId,
            pricedOn:
              position && !holding.isCash
                ? pricedOn(position, security, closes, observedAt)
                : null,
            isSplitSuspected:
              position !== undefined &&
              !holding.isCash &&
              isSplitSuspected(position, securities, inputs, observedAt),
            dayChange: change?.dayChange ?? null,
            dayChangeGap: holding.isCash
              ? null
              : change
                ? change.gap
                : { reason: 'no-price' },
          };
        }),
        history: accountHistory(
          snapshots,
          activity.get(acct.id) ?? [],
          coverage,
          securities,
          holdingIds,
          acct.currency,
        ),
      };
    });
  }
  function ingestBatch(batch: SourceBatch): SourceIngestionSummary {
    const { source, version, observedAt } = batch;
    return repository.atomic(() => {
      const rejected: SourceRejection[] = [...batch.rejected];
      function attempt<T>(
        kind: SourceRejection['kind'],
        externalId: string,
        operation: () => T,
      ): T | undefined {
        try {
          return repository.atomic(operation);
        } catch (error) {
          if (!isFinancialDataError(error)) throw error;
          rejected.push({ kind, externalId, reason: error.message });
          return undefined;
        }
      }
      const accounts = new Map<string, FinancialAccount>();
      for (const { externalId, definition, balance } of batch.accounts) {
        const registered = attempt('account', externalId, () =>
          registerAccount(source, externalId, definition),
        );
        if (!registered) continue;
        accounts.set(externalId, registered);
        // A balance that cannot be trusted is reported on its own; the
        // account and its transactions still import.
        if (balance !== undefined) {
          attempt('balance', externalId, () =>
            saveBalance(source, registered, version, balance),
          );
        }
      }
      // When each account was last collected. An account the source sent
      // but that could not be read still counts as returned, without a new
      // date: a rejected record is never treated as gone.
      for (const entry of batch.accounts) {
        repository.markAccountSeen(
          source,
          entry.externalId,
          version,
          accounts.has(entry.externalId)
            ? (entry.observedAt ?? observedAt)
            : null,
        );
      }
      for (const rejection of batch.rejected) {
        if (rejection.kind === 'account') {
          repository.markAccountSeen(
            source,
            rejection.externalId,
            version,
            null,
          );
        }
      }
      // Only a batch that lists every account can show one is gone.
      if (batch.accountsComplete !== false) {
        repository.recordSourceVersion(source, version);
      }
      const outcomes: IngestionResult['outcome'][] = [];
      for (const transaction of batch.transactions) {
        const acct = accounts.get(transaction.sourceAccountId);
        if (!acct) {
          rejected.push({
            kind: 'transaction',
            externalId: transaction.externalId,
            reason: 'financial-source-account-unavailable',
          });
          continue;
        }
        const result = attempt('transaction', transaction.externalId, () =>
          ingestObservation(source, {
            ...transaction,
            accountId: acct.id,
            version,
            observedAt,
          }),
        );
        if (result) outcomes.push(result.outcome);
      }
      // Decided after ingestion, so a pending charge replaced by its posted
      // version in this batch is already known under the posted ID.
      const held = new Set([
        ...batch.transactions.map(transaction => transaction.externalId),
        ...rejected
          .filter(rejection => rejection.kind === 'transaction')
          .map(rejection => rejection.externalId),
      ]);
      const known = new Map(
        repository
          .transactionsForSource(source)
          .map(value => [value.externalId, value]),
      );
      const candidates =
        batch.coverage.kind === 'full'
          ? [...known.keys()]
          : batch.coverage.removed;
      let removed = 0;
      for (const externalId of new Set(candidates)) {
        const current = known.get(externalId);
        if (held.has(externalId) || !current || current.status === 'removed') {
          continue;
        }
        if (
          attempt('transaction', externalId, () =>
            ingestObservation(source, removalOf(current, version, observedAt)),
          )
        ) {
          removed++;
        }
      }
      // Investment data, after the accounts it belongs to are registered.
      const portfolioSummary = portfolio.ingest(batch, accounts, attempt);
      // With every transaction of the batch in place.
      detectMatches();
      function count(...kinds: IngestionResult['outcome'][]) {
        return outcomes.filter(outcome => kinds.includes(outcome)).length;
      }
      return {
        source,
        version,
        accounts: accounts.size,
        created: count('created'),
        updated: count('updated'),
        unchanged: count('unchanged'),
        removed,
        ignored: count('stale', 'superseded'),
        rejected,
        ...(portfolioSummary ? { portfolio: portfolioSummary } : {}),
      };
    });
  }
  function projection(fileId: string, budgetCurrency: string) {
    const accounts = new Map<string, FinancialAccount>(
      repository.accounts(fileId).map(acct => [acct.id, acct]),
    );
    const entries = repository.transactions(fileId);
    const plan = buildLedgerProjection(
      entries,
      accounts,
      budgetCurrency,
      latestBalances(repository.balances()),
      repository.openingRows(fileId),
      trackingOf(accounts.values()),
      portfolioRepository.valuationRows(fileId),
    );
    return {
      ...plan,
      ...transfers.plan(fileId, plan, entries, accounts),
      ...refunds.plan(fileId, plan, entries, accounts),
    };
  }
  // For each account not mapped in this budget, the mapped account it looks
  // like (lists only; each account is unsealed once).
  function lookalikes(entries: readonly AccountEntry[]) {
    const mapped = entries.filter(e => e.account.actualAccountId !== null);
    const isGone = goneFrom();
    const result = new Map<string, string>();
    for (const entry of entries) {
      if (entry.account.actualAccountId !== null) continue;
      const [twin] = twinsAmong(entry, mapped, isGone);
      if (twin !== undefined) result.set(entry.account.id, twin);
    }
    return result;
  }
  // Reads which accounts each connection stopped reporting (SQL only).
  function goneFrom(): IsGone {
    const collections = repository.accountCollections();
    return (accountId, connection) =>
      collections
        .get(accountId)
        ?.find(
          c =>
            c.provider === connection.provider &&
            c.connectionId === connection.connectionId,
        )?.missing === true;
  }
  // The mapped accounts this one looks like in a budget, first the one the
  // list names, reading only the accounts mapped there.
  function twinsOf(id: string, fileId: string): string[] {
    const me = repository.accountEntry(id, fileId);
    if (!me?.definition.fingerprint) return [];
    const mapped = repository
      .mappedAccountIds(fileId)
      .filter(other => other !== id)
      .map(other => repository.accountEntry(other, fileId))
      .filter((entry): entry is AccountEntry => entry !== undefined);
    return twinsAmong(me, mapped, goneFrom());
  }
  function mapInTransaction(
    id: string,
    fileId: string,
    actualId: string,
    importStartDate: string | null,
    {
      guard = true,
      confirmDistinct,
    }: { guard?: boolean; confirmDistinct?: string } = {},
  ) {
    const existing = account(id, fileId);
    if (
      existing.actualAccountId !== null &&
      existing.actualAccountId !== actualId
    ) {
      throw new Error('financial-account-already-mapped');
    }
    // Mapping a bank account linked again beside its old link adds every
    // row a second time, with a second opening: it replaces the old one
    // instead (plans/w2-3-replace.md, decision 6). A move keeps its own
    // account and is not asked. The owner may say it is a different
    // account, naming the one it was shown: refused if that is no longer
    // the one found (the screen is out of date). Every account it looks
    // like and was shown is then recorded, and not asked about again; any
    // other is asked about on its own.
    const twins =
      guard && existing.actualAccountId === null ? twinsOf(id, fileId) : [];
    if (twins.length > 0) {
      if (confirmDistinct === undefined) {
        throw new Error('financial-account-looks-mapped');
      }
      if (confirmDistinct !== twins[0]) {
        throw new Error('financial-distinct-changed');
      }
      const definition = repository.definition(id);
      repository.updateDefinition(id, {
        ...definition,
        distinctFrom: [...(definition.distinctFrom ?? []), twins[0]],
      });
    }
    repository.mapAccount(fileId, id, actualId, importStartDate);
    // Newly mapped here (for the first time, or again after unmapping):
    // removals recorded while it had no link here do not delete rows the
    // user kept. Removals pending from before the unmap kept their link
    // (see unmapAccount) and are left alone.
    if (existing.actualAccountId === null) {
      repository.excludeRemovals(
        fileId,
        repository
          .accountTransactions(fileId, id)
          .filter(entry => entry.value.status === 'removed')
          .map(entry => entry.value.id),
      );
    }
  }
  function unmapInTransaction(id: string, fileId: string) {
    if (account(id, fileId).actualAccountId === null) {
      throw new Error('financial-account-not-mapped');
    }
    endUndo(id, fileId);
    portfolioRepository.forgetValuationRows(fileId, id);
    repository.unmapAccount(
      fileId,
      id,
      repository
        .accountTransactions(fileId, id)
        .filter(
          entry =>
            entry.value.status === 'removed' && !entry.removalAcknowledged,
        )
        .map(entry => entry.value.id),
    );
    repository.leaveOut(fileId, id);
  }
  // Unmaps the account a replacement retires: it must be another account,
  // mapped in this budget to the Actual account the new one fills, and not
  // one of its own connection. Records the replacement on the new account
  // and returns the start date to map with: `importStartDate` when given,
  // otherwise the one recorded when `replaces` replaced this account here
  // (an undo). The new account records what it replaced, so it can be
  // undone the same way. Never a sibling of one connection.
  function replaceInTransaction(
    id: string,
    fileId: string,
    actualId: string,
    replaces: string,
    importStartDate: string | null | undefined,
  ): {
    start: string | null;
    isUndo: boolean;
    /** The replaced account's mapping here, read before the unmap. */
    mapping?: MappingSnapshot;
  } {
    const old = account(replaces, fileId);
    const mine = account(id, fileId);
    // An investment account's budget side is its valuation rows (W5.1),
    // which an unmap forgets and the replacement record does not keep: it
    // is never replaced, nor replaces another, here.
    if (old.type === 'investment' || mine.type === 'investment') {
      throw new Error('financial-replace-investment');
    }
    // An undo: the record of what `replaces` replaced here, which the first
    // sync that writes to it, or its unmapping, clears.
    const record = repository.definition(replaces).replaced?.[fileId];
    const isUndo = record?.account === id;
    // A sibling of one connection only once the connection stopped
    // reporting it (the bank account given a new ID there), or to undo
    // that replacement, when the connection still reports the new one.
    const isGone = goneFrom();
    if (
      old.id === id ||
      old.actualAccountId !== actualId ||
      (!isUndo && !sharedConnections(old, mine).every(c => isGone(old.id, c)))
    ) {
      throw new Error('financial-replace-mismatch');
    }
    const start =
      importStartDate !== undefined
        ? importStartDate
        : isUndo
          ? record.importStartDate
          : undefined;
    if (start === undefined) throw new Error('financial-undo-expired');
    // The old mapping exactly as stored (its opening and every row link),
    // read before the unmap drops it, so an undo puts it back as it was.
    const mapping = isUndo
      ? undefined
      : repository.mappingSnapshot(fileId, replaces);
    unmapInTransaction(replaces, fileId);
    // An undo puts things back as they were, with nothing to undo. A row
    // the snapshot holds that another link holds now (the new account's
    // pending removal of an adopted row) means it can no longer be.
    if (isUndo) {
      if (record.mapping) {
        if (!isFree(fileId, id, record.mapping)) {
          throw new Error('financial-undo-expired');
        }
        repository.restoreMapping(fileId, id, record.mapping);
      }
      return { start, isUndo };
    }
    const definition = repository.definition(id);
    repository.updateDefinition(id, {
      ...definition,
      replaced: {
        ...definition.replaced,
        [fileId]: {
          account: replaces,
          importStartDate: old.importStartDate,
          ...(mapping && keepsSnapshot(mapping) ? { mapping } : {}),
        },
      },
    });
    return { start, isUndo, mapping };
  }
  // Whether every budget row a snapshot links is free for `id` to hold
  // again: held by nothing, or already by the same transaction or opening.
  function isFree(fileId: string, id: string, snapshot: MappingSnapshot) {
    const opening = snapshot.openingTransactionId;
    if (
      opening !== null &&
      (repository.transactionForActual(fileId, opening) ||
        (repository.openingForActual(fileId, opening) ?? id) !== id ||
        portfolioRepository.valuationForActual(fileId, opening))
    ) {
      return false;
    }
    return snapshot.transactions.every(
      ({ transactionId, actualTransactionId }) =>
        actualTransactionId === null ||
        ((repository.transactionForActual(fileId, actualTransactionId) ??
          transactionId) === transactionId &&
          !repository.openingForActual(fileId, actualTransactionId) &&
          !portfolioRepository.valuationForActual(fileId, actualTransactionId)),
    );
  }
  // A replacement can be undone until the first sync writes to the new
  // account here, or it is unmapped: then its record goes (D5).
  function endUndo(id: string, fileId: string) {
    const definition = repository.definition(id);
    if (!definition.replaced?.[fileId]) return;
    const { [fileId]: _ended, ...rest } = definition.replaced;
    repository.updateDefinition(id, { ...definition, replaced: rest });
  }
  // This account's part of the budget's plan: its rows and its opening. The
  // revision hashes them without the Actual account's ID, so a preview for an
  // account the app has not created yet matches the map that creates it.
  function preview(
    id: string,
    fileId: string,
    actualId: string,
    budgetCurrency: string,
  ): MappingPreview {
    const plan = projection(fileId, budgetCurrency);
    const mine = new Set(
      repository.accountTransactions(fileId, id).map(entry => entry.value.id),
    );
    const upserts = plan.upserts.filter(u => mine.has(u.canonicalId));
    const openings = (plan.openings ?? []).filter(
      o => o.financialAccountId === id,
    );
    // What else the mapping brings: removals still to apply to its rows,
    // links between its rows and another mapped account's, and the wallet
    // rows those links or the target account hold.
    const deletions = plan.deletions.filter(d => mine.has(d.canonicalId));
    const transfers = (plan.transfers ?? []).filter(
      t => mine.has(t.out.canonicalId) || mine.has(t.in.canonicalId),
    );
    const linked = new Set(transfers.map(t => t.matchId));
    const walletRows = (plan.walletRows ?? []).filter(
      w => linked.has(w.matchId) || w.transaction.account === actualId,
    );
    // Hashed without the target's ID (a new account's is made up) and
    // without what only the budget's own syncing changes (acknowledged
    // rows, link reports), so only a source or a decision moves it. The
    // bank balance is left out: the opening already carries it.
    const target = (acct: string) => (acct === actualId ? null : acct);
    const unlinked = (transaction: PlannedTransaction) => ({
      ...transaction,
      account: target(transaction.account),
    });
    const side = (s: LedgerPlanTransferSide) => ({
      canonicalId: s.canonicalId,
      importedId: s.importedId,
      account: target(s.account),
    });
    const byId = (a: string, b: string) => a.localeCompare(b);
    const revision = createHash('sha256')
      .update(
        stable({
          upserts: upserts
            .map(u => unlinked(u.transaction))
            .sort((a, b) => byId(a.imported_id, b.imported_id)),
          openings: openings.map(o => unlinked(o.transaction)),
          deletions: deletions.map(d => d.importedId).sort(byId),
          transfers: transfers
            .map(t => ({
              matchId: t.matchId,
              revision: t.revision,
              decidedBy: t.decidedBy,
              out: side(t.out),
              in: side(t.in),
              funding: t.funding ?? null,
            }))
            .sort((a, b) => byId(a.matchId, b.matchId)),
          walletRows: walletRows
            .map(w => ({
              matchId: w.matchId,
              revision: w.revision,
              kind: w.kind,
              transaction: unlinked(w.transaction),
            }))
            .sort((a, b) =>
              byId(a.transaction.imported_id, b.transaction.imported_id),
            ),
        }),
      )
      .digest('hex');
    return { upserts, openings, deletions, transfers, walletRows, revision };
  }
  return {
    registerAccount(
      source: Source,
      externalId: string,
      definition: AccountDefinition,
      canonicalId?: string,
    ): FinancialAccount {
      return registerAccount(source, externalId, definition, canonicalId);
    },
    ingestBatch(batch: SourceBatch): SourceIngestionSummary {
      validateSource(batch.source);
      // Checked once here so a malformed batch fails whole, before any of it
      // is written, instead of record by record.
      validateVersion(batch.version);
      if (typeof batch.observedAt !== 'string') {
        throw new Error('invalid-financial-timestamp');
      }
      validateTimestamp(batch.observedAt);
      validatePortfolioBatch(batch);
      return ingestBatch(batch);
    },
    // Securities, holding snapshots and investment activity
    // (financial/portfolio). Read-only here; batches write them.
    portfolio: portfolio.reads,
    // The profile's transfer matches (financial/transfers). Read-only here;
    // ingestion and budget reports change them.
    transferMatches: () => transfers.matches(),
    resolveAccount(source: Source, externalId: string): FinancialAccount {
      validateSource(source);
      identifier(externalId);
      const id = repository.accountSource(source, externalId);
      if (!id) throw new Error('financial-source-account-not-mapped');
      return account(id);
    },
    // With a budget, each account carries that budget's mapping; without
    // one, none.
    account(id: string, fileId?: string) {
      if (fileId !== undefined) activeBudget(fileId);
      return account(id, fileId ?? null);
    },
    accounts(fileId?: string): FinancialAccount[] {
      if (fileId !== undefined) activeBudget(fileId);
      return repository.accounts(fileId ?? null);
    },
    /**
     * The accounts, each with whether its holdings come through and when it
     * was last collected.
     */
    accountList(fileId?: string): FinancialAccountListEntity[] {
      if (fileId !== undefined) activeBudget(fileId);
      const collections = repository.accountCollections();
      // Each account is unsealed once, for the list and its lookalikes.
      const entries = repository.accountEntries(fileId ?? null);
      const twins = fileId === undefined ? null : lookalikes(entries);
      const isGone = goneFrom();
      const stillReports = (
        id: string,
        connection: FinancialAccount['connections'][number],
      ) => isConnected(connection) && !isGone(id, connection);
      const relinked = findRelinked(entries, stillReports);
      const { leftOut, decided } = repository.accountDecisions(fileId ?? null);
      // A bank account linked again keeps what was decided about the old
      // link, also where that they are one account is only likely.
      const decidedBefore = (id: string) =>
        relinked.get(id)?.maybeSameAs.some(other => decided.has(other)) ===
          true ||
        [...relinked].some(
          ([old, { supersededBy }]) => supersededBy === id && decided.has(old),
        );
      return entries.map(entry => ({
        ...entry.account,
        ...(twins ? { looksLike: twins.get(entry.account.id) ?? null } : {}),
        leftOut: leftOut.has(entry.account.id),
        undecided:
          !decided.has(entry.account.id) &&
          !decidedBefore(entry.account.id) &&
          entry.account.connections.some(connection =>
            stillReports(entry.account.id, connection),
          ),
        ...(relinked.get(entry.account.id) ?? {
          supersededBy: null,
          maybeSameAs: [],
        }),
        collections: collections.get(entry.account.id) ?? [],
        holdings:
          entry.account.type !== 'investment'
            ? null
            : portfolioRepository.hasSnapshot(entry.account.id)
              ? 'tracked'
              : 'missing',
      }));
    },
    /**
     * Every investment account, valued from its latest holdings snapshot and
     * checked against the broker's total, with totals by currency (W5.1).
     * With a budget, each account carries that budget's mapping, and what a
     * mapped one was worth day by day.
     */
    portfolioOverview({
      fileId,
      now = new Date(),
    }: { fileId?: string; now?: Date } = {}): PortfolioOverview {
      if (fileId !== undefined) activeBudget(fileId);
      const securities = securityMap();
      const inputs = portfolioInputs(
        repository
          .accounts(fileId ?? null)
          .filter(acct => acct.type === 'investment'),
      );
      const accounts = inputs.map(
        input => summarizeAccount(input, securities, now).summary,
      );
      return {
        accounts,
        totals: portfolioTotals(accounts),
        dailyValues: Object.fromEntries(
          inputs
            .filter(({ account: acct }) => acct.actualAccountId !== null)
            .map(({ account: acct }) => [
              acct.id,
              dailyValues(
                valueHistory(
                  portfolioRepository.snapshots(acct.id),
                  securities,
                  acct.currency,
                ),
              ),
            ]),
        ),
      };
    },
    /**
     * The overview with every position of every account, and what they were
     * worth together over time (W5.1).
     */
    portfolioHoldings({
      fileId,
      now = new Date(),
    }: { fileId?: string; now?: Date } = {}): PortfolioHoldings {
      if (fileId !== undefined) activeBudget(fileId);
      const figures = portfolioFigures(
        repository
          .accounts(fileId ?? null)
          .filter(acct => acct.type === 'investment'),
        now,
      );
      const accounts = figures.map(({ summary }) => summary);
      return {
        accounts,
        totals: portfolioTotals(accounts),
        positions: figures
          .flatMap(({ summary, holdings }) =>
            holdings.map(holding => ({
              ...holding,
              accountId: summary.accountId,
            })),
          )
          .sort((a, b) => largestFirst(a.value, b.value)),
        history: portfolioHistory(
          figures.map(({ summary, history }) => ({
            currency: summary.currency,
            history,
          })),
        ),
      };
    },
    /** One investment account's holdings, value history and activity (W5.1). */
    portfolioAccount(
      id: string,
      { fileId, now = new Date() }: { fileId?: string; now?: Date } = {},
    ): PortfolioAccountDetail {
      if (fileId !== undefined) activeBudget(fileId);
      identifier(id);
      const acct = account(id, fileId ?? null);
      if (acct.type !== 'investment') {
        throw new Error('financial-portfolio-account-not-investment');
      }
      const [{ summary, holdings, history }] = portfolioFigures([acct], now);
      const { securities, holdingIds } = holdingMatches();
      const coverage = portfolioRepository
        .activityCoverage()
        .find(
          ({ source }) =>
            source.provider === summary.source?.provider &&
            source.connectionId === summary.source.connectionId,
        );
      return {
        account: summary,
        holdings,
        history,
        activity: activityList(
          portfolio.reads.activity(acct.id),
          securities,
          holdingIds,
          acct.currency,
        ),
        activityThrough: coverage?.to ?? null,
      };
    },
    /**
     * One security at every account of the profile that holds it, or did:
     * `id` is a holding's `holdingId`, or any of its securities' IDs (W5.1).
     */
    portfolioHolding(
      id: string,
      { fileId, now = new Date() }: { fileId?: string; now?: Date } = {},
    ): PortfolioHoldingDetail {
      if (fileId !== undefined) activeBudget(fileId);
      identifier(id);
      const { securities, holdingIds, closes } = holdingMatches();
      // A holding ID can change (matching.ts), so a link finds the holding by
      // any of its securities.
      const holdingId = holdingIds.get(id);
      const named = holdingId && securities.get(holdingId);
      if (!named) throw new Error('financial-portfolio-holding-not-found');
      const isThis = (securityId: string) =>
        holdingIds.get(securityId) === holdingId;
      const coverage = portfolioRepository.activityCoverage();

      const accounts = repository
        .accounts(fileId ?? null)
        .filter(acct => acct.type === 'investment');
      const figures = portfolioFigures(accounts, now);
      const summaries = figures.map(({ summary }) => summary);
      return {
        holdingId,
        name: named.name,
        ticker: named.ticker,
        accounts: summaries,
        totals: portfolioTotals(summaries),
        positions: figures
          .flatMap(({ summary, holdings }) =>
            holdings
              .filter(holding => holding.holdingId === holdingId)
              .map(holding => ({ ...holding, accountId: summary.accountId })),
          )
          .sort((a, b) => largestFirst(a.value, b.value)),
        lots: portfolioInputs(accounts).flatMap(({ account: acct, snapshot }) =>
          (snapshot?.positions ?? [])
            .filter(({ securityId }) => isThis(securityId))
            .flatMap(position =>
              positionLots(position, acct.id, acct.currency),
            ),
        ),
        history: holdingHistory(
          accounts.map(acct => {
            const inputs = {
              activity: portfolio.reads.activity(acct.id),
              coverage,
              securities,
              holdingIds,
              currency: acct.currency,
            };
            // Each day's cost as its trades gave it then, where the broker
            // sent none.
            return {
              currency: acct.currency,
              snapshots: portfolioRepository
                .snapshots(acct.id)
                .map(snapshot => ({
                  ...snapshot,
                  positions: withDerivedBasis(snapshot, inputs, isThis),
                })),
            };
          }),
          isThis,
          securities,
        ),
        closes: holdingCloses(closes, isThis, securities),
        activity: accounts
          .flatMap(acct =>
            activityList(
              portfolio.reads
                .activity(acct.id)
                .filter(
                  ({ securityId }) => securityId !== null && isThis(securityId),
                ),
              securities,
              holdingIds,
              acct.currency,
            ),
          )
          .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
        activityCoverage: summaries.flatMap(({ accountId, source }) => {
          const read = coverage.find(
            entry =>
              source !== null &&
              entry.source.provider === source.provider &&
              entry.source.connectionId === source.connectionId,
          );
          return read
            ? [
                {
                  accountId,
                  from: read.from,
                  to: read.to,
                  hasRefused: read.refusedOn.length > 0,
                },
              ]
            : [];
        }),
      };
    },
    // Maps a canonical account to one Actual account in one of the profile's
    // budgets. Each budget has its own mapping, so one account can fill an
    // account in several budgets, and several accounts can fill the same
    // Actual account. Calling it again with the same Actual account changes
    // only the start date; null imports all history.
    mapAccount(
      id: string,
      fileId: string,
      actualId: string,
      // Undefined only when undoing a replacement: the old start date is put
      // back.
      importStartDate: string | null | undefined,
      {
        preview: expected,
        moveFrom,
        offBudget,
        replaces,
        confirmDistinct,
        adopt,
        adoptOpening,
        onlyUndecided,
      }: {
        // The app adds it by itself, unasked: refused once anyone decided
        // about it, so neither a second device nor a late one undoes that.
        onlyUndecided?: boolean;
        // The preview the user confirmed: refused if what it showed changed.
        preview?: { revision: string; budgetCurrency: string };
        // A move: the Actual account it is mapped to now. Unmapped and
        // mapped again in the same transaction, so a refused move keeps the
        // old mapping; refused if the mapping is no longer this.
        moveFrom?: string;
        // The app says the budget account is off budget. An investment
        // account maps only to one (W5.1): on budget its value would count
        // as income. The app checks first; this holds for any caller.
        offBudget?: boolean;
        // A replacement: the financial account that fills this Actual
        // account now (the old link of a bank account linked again). It is
        // unmapped in the same transaction; refused unless it is mapped
        // here to this Actual account. Mapping it back the same way undoes
        // the replacement.
        replaces?: string;
        // The owner says this account is not the mapped one it looks like,
        // naming the account it was shown.
        confirmDistinct?: string;
        // In a replacement, the budget rows the new account takes over
        // (each the old account's, paired with one of the new account's
        // transactions) and the old opening row. Recorded in the same
        // transaction, so the next sync's acknowledgement of them writes
        // nothing new and the replacement can still be undone.
        adopt?: readonly AdoptedRow[];
        adoptOpening?: string;
      } = {},
    ) {
      activeBudget(fileId);
      identifier(actualId);
      if (moveFrom !== undefined) identifier(moveFrom);
      const adopts = adopt !== undefined || adoptOpening !== undefined;
      if (adopts && replaces === undefined) {
        throw new Error('invalid-financial-adoption');
      }
      if (replaces !== undefined) identifier(replaces);
      if (moveFrom !== undefined && replaces !== undefined) {
        throw new Error('invalid-financial-replacement');
      }
      if (account(id, fileId).type === 'investment' && offBudget !== true) {
        throw new Error('investment-needs-off-budget');
      }
      validStartDate(importStartDate, replaces);
      return repository.atomic(() => {
        if (
          onlyUndecided &&
          repository.accountDecisions(fileId).decided.has(id)
        ) {
          throw new Error('financial-account-decided');
        }
        if (moveFrom !== undefined) {
          if (account(id, fileId).actualAccountId !== moveFrom) {
            throw new Error('financial-mapping-changed');
          }
          if (moveFrom !== actualId) unmapInTransaction(id, fileId);
        }
        const replaced =
          replaces !== undefined
            ? replaceInTransaction(
                id,
                fileId,
                actualId,
                replaces,
                importStartDate,
              )
            : undefined;
        if (replaced?.isUndo && adopts) {
          throw new Error('invalid-financial-adoption');
        }
        const start = replaced ? replaced.start : importStartDate;
        if (start === undefined) throw new Error('invalid-financial-date');
        mapInTransaction(id, fileId, actualId, start, {
          guard: moveFrom === undefined,
          confirmDistinct,
        });
        // The user confirmed a preview: refuse if what it showed changed
        // since (plans/w2-3-history.md).
        if (
          expected &&
          preview(id, fileId, actualId, expected.budgetCurrency).revision !==
            expected.revision
        ) {
          throw new Error('financial-preview-changed');
        }
        // Only the replaced account's own rows here, as its mapping held
        // them, can be taken over: never another row of the budget.
        const oldRows = new Set(
          (replaced?.mapping?.transactions ?? []).flatMap(t =>
            t.actualTransactionId === null ? [] : [t.actualTransactionId],
          ),
        );
        for (const { canonicalId, actualTransactionId } of adopt ?? []) {
          identifier(canonicalId);
          if (
            transaction(canonicalId, fileId).value.accountId !== id ||
            !oldRows.has(actualTransactionId)
          ) {
            throw new Error('financial-adoption-mismatch');
          }
          acknowledgeTransaction(fileId, canonicalId, actualTransactionId);
        }
        if (adoptOpening !== undefined) {
          if (adoptOpening !== replaced?.mapping?.openingTransactionId) {
            throw new Error('financial-adoption-mismatch');
          }
          acknowledgeOpening(fileId, id, adoptOpening);
        }
        return account(id, fileId);
      });
    },
    // What mapping this account to an Actual account would plan for it,
    // without saving the mapping: it is made, read through the real
    // projection, and rolled back in one transaction. A move to another
    // Actual account is previewed as the unmap and map the app sends.
    previewMapping(
      id: string,
      fileId: string,
      actualId: string,
      importStartDate: string | null | undefined,
      budgetCurrency: string,
      {
        replaces,
        confirmDistinct,
      }: { replaces?: string; confirmDistinct?: string } = {},
    ): MappingPreview {
      activeBudget(fileId);
      identifier(actualId);
      if (replaces !== undefined) identifier(replaces);
      validStartDate(importStartDate, replaces);
      let result: MappingPreview | undefined;
      try {
        repository.atomic(() => {
          const existing = account(id, fileId).actualAccountId;
          if (existing !== null && existing !== actualId) {
            // A move and a replacement at once is refused, as by the map.
            if (replaces !== undefined) {
              throw new Error('invalid-financial-replacement');
            }
            unmapInTransaction(id, fileId);
          }
          // What the replaced account held here, read before it went.
          const replaced =
            replaces !== undefined
              ? replaceInTransaction(
                  id,
                  fileId,
                  actualId,
                  replaces,
                  importStartDate,
                )
              : undefined;
          const old = replaced?.mapping;
          const start = replaced ? replaced.start : importStartDate;
          if (start === undefined) throw new Error('invalid-financial-date');
          // A preview of a move is asked like a plain mapping; only an
          // account new to this budget is checked.
          mapInTransaction(id, fileId, actualId, start, {
            guard: existing === null,
            confirmDistinct,
          });
          result = preview(id, fileId, actualId, budgetCurrency);
          if (old) {
            result.replaced = {
              rows: old.transactions.flatMap(
                ({ transactionId, actualTransactionId }) =>
                  actualTransactionId === null
                    ? []
                    : [{ canonicalId: transactionId, actualTransactionId }],
              ),
              opening: old.openingTransactionId,
              undo: keepsSnapshot(old) ? 'exact' : 'start-date',
            };
          }
          throw ROLLBACK;
        });
      } catch (error) {
        if (error !== ROLLBACK) throw error;
      }
      if (!result) throw new Error('financial-preview-failed');
      return result;
    },
    // Stops filling an Actual account from this account in one budget. The
    // rows it already wrote stay as ordinary rows that no longer follow the
    // bank. A removal the source recorded before now and this budget has not
    // applied keeps its link, so it still applies after a move or a restore.
    // Mapping it again plans every row from the start date with its same
    // import ID, so the app links the rows already in the budget (in whatever
    // account they sit) instead of adding copies.
    // It is recorded as left out of this budget, also when it was not mapped
    // here ("Don't import"), so the app never adds it by itself.
    unmapAccount(id: string, fileId: string) {
      activeBudget(fileId);
      return repository.atomic(() => {
        if (account(id, fileId).actualAccountId === null) {
          repository.leaveOut(fileId, id);
        } else {
          unmapInTransaction(id, fileId);
        }
        return account(id, fileId);
      });
    },
    ingest(source: Source, observations: Observation[]): IngestionResult[] {
      validateSource(source);
      return repository.atomic(() => {
        const results = observations.map(observation =>
          ingestObservation(source, observation),
        );
        detectMatches();
        return results;
      });
    },
    transactions(): FinancialTransaction[] {
      return repository.transactions().map(record => record.value);
    },
    /**
     * Transactions that first arrived after `since` (an ISO time), with when
     * they did: for alerts on what is new. A later version of a transaction
     * (pending then posted) does not make it new again.
     */
    transactionsFirstSeenSince(
      since: string,
    ): { value: FinancialTransaction; firstSeenAt: string }[] {
      if (Number.isNaN(Date.parse(since))) {
        throw new Error('invalid-financial-time');
      }
      return repository.transactionsFirstSeenSince(since);
    },
    /**
     * Connections that have delivered at least one transaction: a bank's
     * first sync can succeed with nothing while its import is still
     * being prepared.
     */
    connectionsWithTransactions(): {
      provider: string;
      connectionId: string;
    }[] {
      return repository.connectionsWithTransactions();
    },
    /** This profile's transactions among `ids`; others are left out. */
    transactionsById(ids: readonly string[]): FinancialTransaction[] {
      return [...new Set(ids)].flatMap(id => {
        const record = repository.transactionRecord(id);
        return record ? [record.value] : [];
      });
    },
    // The latest balance each source reported for each account.
    balances() {
      return repository.balances();
    },
    // What each account held on each day a source dated a balance, by account
    // and day. A day without one was not reported: it is not zero.
    balanceHistory(): DailyBalance[] {
      return oneBalancePerDay(repository.dailyBalances());
    },
    history(source: Source, externalId: string): Observation[] {
      validateSource(source);
      identifier(externalId);
      return repository.history(source, externalId);
    },
    // One batch of what a sync applied, recorded together or not at all. A
    // large sync sends several batches; each stands on its own.
    // Only for transactions of accounts mapped to this budget: one budget
    // cannot record rows for another.
    acknowledgeLedger(
      fileId: string,
      {
        transactions,
        removals,
        openings = [],
        valuations = [],
        transfers: transferReports = [],
        refunds: refundReports = [],
      }: LedgerAcknowledgement,
    ) {
      activeBudget(fileId);
      repository.atomic(() => {
        // The accounts a sync wrote a new row or opening to, or removed a
        // row from, whose replacement can no longer be undone. A pair
        // acknowledged again (the rows a replacement adopted, every sync)
        // writes nothing.
        const written = new Set<string>();
        for (const { canonicalId, actualTransactionId } of transactions) {
          identifier(canonicalId);
          const { value } = transaction(canonicalId);
          requireInBudget(value, fileId);
          if (
            acknowledgeTransaction(fileId, canonicalId, actualTransactionId)
          ) {
            written.add(value.accountId);
          }
        }
        for (const canonicalId of removals) {
          identifier(canonicalId);
          const record = transaction(canonicalId);
          requireInBudget(record.value, fileId);
          if (record.value.status !== 'removed') {
            throw new Error('financial-transaction-not-removed');
          }
          repository.acknowledgeRemoval(fileId, canonicalId);
          // An applied removal deletes the row: an undo would link a row
          // that is gone.
          written.add(record.value.accountId);
        }
        for (const { financialAccountId, actualTransactionId } of openings) {
          if (
            acknowledgeOpening(fileId, financialAccountId, actualTransactionId)
          ) {
            written.add(financialAccountId);
          }
        }
        for (const accountId of written) endUndo(accountId, fileId);
        for (const {
          financialAccountId,
          month,
          actualTransactionId,
        } of valuations) {
          acknowledgeValuation(
            fileId,
            financialAccountId,
            month,
            actualTransactionId,
          );
        }
        transfers.acknowledge(fileId, transferReports, id =>
          requireInBudget(transaction(id).value, fileId),
        );
        refunds.acknowledge(fileId, refundReports, id =>
          requireInBudget(transaction(id).value, fileId),
        );
      });
    },
    // The plan for one budget: the profile's accounts mapped in it, and the
    // rest held as unmapped, including those mapped only in other budgets.
    projection(fileId: string, budgetCurrency: string) {
      activeBudget(fileId);
      return projection(fileId, budgetCurrency);
    },
    transferReview(fileId: string) {
      activeBudget(fileId);
      const accounts = new Map<string, FinancialAccount>(
        repository.accounts(fileId).map(acct => [acct.id, acct]),
      );
      return transfers.review(
        fileId,
        repository.transactions(fileId),
        accounts,
      );
    },
    decideTransfer(
      fileId: string,
      matchId: string,
      revision: number,
      decision: TransferDecision,
    ) {
      activeBudget(fileId);
      return repository.atomic(() =>
        transfers.decide(matchId, revision, decision, id =>
          requireInBudget(transaction(id).value, fileId),
        ),
      );
    },
    // The profile's refund matches (financial/refunds). Read-only here.
    refundMatches: () => refunds.matches(),
    refundReview(fileId: string) {
      activeBudget(fileId);
      const accounts = new Map<string, FinancialAccount>(
        repository.accounts(fileId).map(acct => [acct.id, acct]),
      );
      return refunds.review(fileId, repository.transactions(fileId), accounts);
    },
    decideRefund(
      fileId: string,
      matchId: string,
      revision: number,
      decision: RefundDecision,
    ) {
      activeBudget(fileId);
      return repository.atomic(() => {
        refunds.decide(matchId, revision, decision, id =>
          requireInBudget(transaction(id).value, fileId),
        );
        // Proposals that no longer fit what is left of a purchase go.
        refunds.detect(transfers.liveRows());
        return refunds.matches().find(m => m.id === matchId) ?? null;
      });
    },
    // "Pays back…": the user matches an inflow to a purchase by hand.
    pickRefund(fileId: string, purchaseId: string, inflowId: string) {
      activeBudget(fileId);
      return repository.atomic(() => {
        const picked = refunds.pick(
          purchaseId,
          inflowId,
          transfers.liveRows(),
          id => requireInBudget(transaction(id).value, fileId),
        );
        refunds.detect(transfers.liveRows());
        const now = refunds.matches();
        const match = now.find(m => m.id === picked.match?.id);
        if (!match) return null;
        return {
          ...match,
          undo: undoOfPick(match, picked.previous, picked.replaced, id =>
            now.find(m => m.id === id),
          ),
        };
      });
    },
  };
}
