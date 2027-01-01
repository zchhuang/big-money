import { v4 as uuidv4 } from 'uuid';

import * as connection from '#platform/server/connection';
import { logger } from '#platform/server/log';
import { createApp } from '#server/app';
import * as db from '#server/db';
import { PostError } from '#server/errors';
import {
  forgetBankBalances,
  readBankBalanceCheck,
} from '#server/financial-sync/bank-balance';
import { applyLedgerPlan } from '#server/financial-sync/coordinator';
import type { LedgerSyncResult } from '#server/financial-sync/coordinator';
import { readHeld } from '#server/financial-sync/held';
import {
  adoptRows,
  describeHistory,
} from '#server/financial-sync/history-preview';
import type {
  Adoption,
  HistoryPreview,
} from '#server/financial-sync/history-preview';
import {
  refundCandidates,
  reviewRefunds,
} from '#server/financial-sync/refunds';
import type {
  RefundCandidate,
  RefundHeldReason,
  RefundReviewItem,
} from '#server/financial-sync/refunds';
import {
  adoptOrphanedReplacements,
  confirmReplacement,
  endReplacementsWrittenBy,
  forgetReplacement,
  keepsUndoFor,
  listReplacements,
  readReplacement,
  revertReplacement,
  sortReplacement,
  undoReplacementRows,
  writeReplacement,
} from '#server/financial-sync/replacement';
import type {
  ReplacementAdoption,
  ReplacementRecord,
} from '#server/financial-sync/replacement';
import { reviewTransfers } from '#server/financial-sync/transfers';
import type { TransferReviewItem } from '#server/financial-sync/transfers';
import { runMutator } from '#server/mutators';
import { post } from '#server/post';
import { batchMessages } from '#server/sync';
import { batchUpdateTransactions } from '#server/transactions';
import type {
  FinancialAccountEntity,
  FinancialAccountListEntity,
  HeldReview,
  LedgerAcknowledgement,
  LedgerPlan,
  MappingPreview,
  RefundDecision,
  RefundReviewEntry,
  RefundUndoStep,
  TransferDecision,
  TransferReviewEntry,
} from '#types/models';

import {
  addAlertChannel,
  dismissAlerts,
  getAlertChannels,
  getAlerts,
  getAlertSettings,
  markAlertsRead,
  removeAlertChannel,
  replaceAlertChannelKey,
  setAlertSettings,
  testAlertChannel,
} from './alerts';
import { refreshBanks } from './bank-refresh';
import type { BankRefresh } from './bank-refresh';
import { reportBillAlerts } from './bill-alerts';
import { reportBudgetAlerts } from './budget-alerts';
import {
  addBankConnectionInvestments,
  completeBankConnectionLink,
  getBankConnectionLinkScope,
  getBankConnections,
  getBankFreshness,
  loadBankConnectionHistory,
  refreshBankConnection,
  removeBankConnection,
  startBankConnectionLink,
} from './connections';
import {
  addEquityDocument,
  getEquityDocument,
  getEquityOverview,
  removeEquityCompany,
  removeEquityDocument,
  removeEquityGrant,
  saveEquityCompany,
  saveEquityGrant,
} from './equity';
import { reportHeldAlerts } from './held-alerts';
import {
  getPortfolioAccount,
  getPortfolioHolding,
  getPortfolioHoldings,
  getPortfolioOverview,
  loadPortfolioFixture,
} from './portfolio';
import { session, settle } from './session';
import type { FinancialResult } from './session';

export type { BankRefresh };

export type FinancialHandlers = {
  'financial-accounts-get': typeof getFinancialAccounts;
  'financial-account-map': typeof mapFinancialAccount;
  'financial-account-preview': typeof previewFinancialAccount;
  'financial-account-replace-undo': typeof undoFinancialReplacement;
  'financial-account-map-new': typeof mapFinancialAccountToNew;
  'financial-account-unmap': typeof unmapFinancialAccount;
  'financial-sync': typeof syncFinancialLedger;
  'financial-balance-check': typeof getBankBalanceCheck;
  'financial-transfers-review': typeof getTransferReview;
  'financial-held-review': typeof getHeldReview;
  'financial-transfer-decide': typeof decideTransfer;
  'financial-transfer-combine': typeof combineTransfer;
  'financial-refunds-review': typeof getRefundReview;
  'financial-refund-decide': typeof decideRefund;
  'financial-refund-undo': typeof undoRefund;
  'financial-refund-candidates': typeof getRefundCandidates;
  'financial-refund-pick': typeof pickRefund;
  'portfolio-overview-get': typeof getPortfolioOverview;
  'portfolio-holdings-get': typeof getPortfolioHoldings;
  'portfolio-account-get': typeof getPortfolioAccount;
  'portfolio-holding-get': typeof getPortfolioHolding;
  'portfolio-fixture-load': typeof loadPortfolioFixture;
  'equity-overview-get': typeof getEquityOverview;
  'equity-company-save': typeof saveEquityCompany;
  'equity-company-remove': typeof removeEquityCompany;
  'equity-grant-save': typeof saveEquityGrant;
  'equity-grant-remove': typeof removeEquityGrant;
  'equity-document-add': typeof addEquityDocument;
  'equity-document-get': typeof getEquityDocument;
  'equity-document-remove': typeof removeEquityDocument;
  'alerts-get': typeof getAlerts;
  'alerts-mark-read': typeof markAlertsRead;
  'alerts-dismiss': typeof dismissAlerts;
  'alerts-budget-report': typeof reportBudgetAlerts;
  'alerts-bills-report': typeof reportBillAlerts;
  'alerts-held-report': typeof reportHeldAlerts;
  'alerts-settings-get': typeof getAlertSettings;
  'alerts-settings-set': typeof setAlertSettings;
  'alerts-channels-get': typeof getAlertChannels;
  'alerts-channel-add': typeof addAlertChannel;
  'alerts-channel-key': typeof replaceAlertChannelKey;
  'alerts-channel-test': typeof testAlertChannel;
  'alerts-channel-remove': typeof removeAlertChannel;
  'bank-connections-get': typeof getBankConnections;
  'bank-freshness-get': typeof getBankFreshness;
  'bank-connection-link-scope': typeof getBankConnectionLinkScope;
  'bank-connection-link': typeof startBankConnectionLink;
  'bank-connection-link-complete': typeof completeBankConnectionLink;
  'bank-connection-refresh': typeof refreshBankConnection;
  'bank-connection-load-history': typeof loadBankConnectionHistory;
  'bank-connection-add-investments': typeof addBankConnectionInvestments;
  'bank-connection-remove': typeof removeBankConnection;
};

async function request<T>(
  path: string,
  body: unknown,
): Promise<FinancialResult<T>> {
  const current = await session();
  if ('error' in current) return current;
  return settle<T>(() =>
    post(current.server.FINANCIAL_SERVER + path, body, current.headers),
  );
}

async function getFinancialAccounts() {
  return request<FinancialAccountListEntity[]>('/accounts', {});
}

type Mapping = Pick<
  FinancialAccountEntity,
  'actualAccountId' | 'importStartDate'
>;

/**
 * The bank account's mapping in this budget now, as the server reports it:
 * null when the server has no such account, an error when it cannot be read.
 */
async function readMapping(
  id: FinancialAccountEntity['id'],
): Promise<FinancialResult<FinancialAccountListEntity | null>> {
  const accounts = await getFinancialAccounts();
  if ('error' in accounts) return accounts;
  if (!Array.isArray(accounts.data)) return { error: 'parse-json' };
  return { data: accounts.data.find(a => a.id === id) ?? null };
}

/**
 * An investment account's value goes only to an off-budget account (W5.1):
 * on budget its market value and Starting Balance would count as income.
 * The type comes from the server's list (`read`). When that list could not
 * be read the mapping goes ahead as before, and the sync holds the
 * account's rows `on-budget` instead, with a warning.
 */
function refusesOnBudgetInvestment(
  account: { offbudget: number | boolean },
  read: FinancialResult<FinancialAccountListEntity | null>,
): boolean {
  return (
    !account.offbudget && 'data' in read && read.data?.type === 'investment'
  );
}

/** Whether a budget account is off budget, for the server's check. */
async function isOffBudget(actualAccountId: string) {
  return Boolean((await db.getAccount(actualAccountId))?.offbudget);
}

/** The bank account's mapping in this budget now, if the server says. */
async function currentMapping(
  id: FinancialAccountEntity['id'],
): Promise<Mapping | null> {
  const mapping = await readMapping(id);
  return 'data' in mapping ? mapping.data : null;
}

/** The budget account a bank account is mapped to now, if the server says. */
async function mappedAccount(
  id: FinancialAccountEntity['id'],
): Promise<string | null> {
  return (await currentMapping(id))?.actualAccountId ?? null;
}

/**
 * After a mapping change the kept bank balance of the accounts involved no
 * longer applies: the check and Reconcile's last bank balance go until the
 * next sync keeps new ones.
 */
async function forgetChecks(accounts: Array<string | null>) {
  const ids = accounts.filter((id): id is string => id !== null);
  if (ids.length === 0) return;
  await runMutator(() => batchMessages(() => forgetBankBalances(ids)));
}

/**
 * The body of a map request: with a confirmed preview, its revision; with
 * `moveFrom`, a move the server makes in one transaction.
 */
function mapBody(
  actualAccountId: string,
  importStartDate: string | null,
  previewRevision: string | undefined,
  moveFrom: string | undefined,
  offBudget: boolean,
  // The mapped account the owner said this one is not.
  confirmDistinct?: string,
) {
  return {
    actualAccountId,
    importStartDate,
    // The server refuses an investment account without it (W5.1).
    offBudget,
    ...(confirmDistinct ? { confirmDistinct } : {}),
    ...(previewRevision === undefined
      ? {}
      : { previewRevision, budgetCurrency: 'USD' }),
    ...(moveFrom === undefined ? {} : { moveFrom }),
  };
}

/**
 * Maps a bank account to a budget account. `moveFrom`, the budget account it
 * fills now, makes it a move: the server unmaps and maps in one transaction,
 * so a refused move leaves the old mapping in place. With a confirmed
 * preview (W2.3), the server refuses if what it showed changed since, and
 * the rows the user chose to keep are then adopted in one mutation: each
 * gets the bank transaction's import ID, so the next sync updates it instead
 * of adding a copy.
 *
 * An adoption holds the sync lock from the map to the last write, so no sync
 * adds the bank's rows in between. It is all or none: if any chosen row no
 * longer fits (`financial-adoption-changed`) or the writes fail
 * (`financial-adoption-failed`), the mapping is put back as it was, and
 * `financial-adoption-not-undone` says that could not be done.
 */
async function mapFinancialAccount(args: MapArgs): Promise<
  FinancialResult<
    FinancialAccountEntity & {
      adoption?: { adopted: string[]; skipped: string[] };
    }
  >
> {
  if (args.replaces !== undefined) {
    const { replaces } = args;
    return locked(() => replaceAndMap({ ...args, replaces }));
  }
  if (!args.adopt?.length) return mapAndAdopt(args);
  return locked(() => mapAndAdopt(args));
}

/** Runs `work` holding the sync off, or refuses while a sync runs. */
async function locked<T>(
  work: () => Promise<FinancialResult<T>>,
): Promise<FinancialResult<T>> {
  if (running) return { error: 'financial-sync-in-progress' };
  const run = work();
  running = run;
  try {
    return await run;
  } finally {
    running = null;
  }
}

const IMPORTED_PREFIX = 'big-money:';

/**
 * Replaces the bank account `replaces` with `id` in the budget account it
 * fills (W2.3 slice 4, plans/w2-3-replace.md). In one mutation the old
 * link's rows chosen in the preview get the new link's import IDs, with a
 * record that undoes it; then the server replaces the mapping and records
 * the same rows, and the opening, as the new link's. When the server
 * refuses, the rows are put back.
 */
async function replaceAndMap({
  id,
  actualAccountId,
  importStartDate,
  previewRevision,
  replaces,
  replacement,
  confirmDistinct,
}: MapArgs & { replaces: string }): Promise<
  FinancialResult<FinancialAccountEntity>
> {
  const account = await db.getAccount(actualAccountId);
  if (!account || account.tombstone) return { error: 'account-not-found' };
  if (account.closed) return { error: 'account-closed' };
  // A replacement this device left half done comes first.
  const pending = await reconcileReplacement(actualAccountId);
  if ('error' in pending) return pending;
  const adopt = replacement?.adopt ?? [];
  const opening = replacement?.opening ?? null;
  let written: Awaited<ReturnType<typeof writeReplacement>> = {
    error: 'financial-adoption-failed',
  };
  try {
    await runMutator(() =>
      batchMessages(async () => {
        written = await writeReplacement(actualAccountId, {
          replaces,
          account: id,
          adopt,
          opening,
        });
      }),
    );
  } catch (error) {
    logger.warn('Writing the replacement failed', error);
    return { error: 'financial-adoption-failed' };
  }
  if ('error' in written) return written;
  let mapped = await request<FinancialAccountEntity>(
    `/accounts/${encodeURIComponent(id)}/map`,
    {
      ...mapBody(
        actualAccountId,
        importStartDate,
        previewRevision,
        undefined,
        Boolean(account.offbudget),
        confirmDistinct,
      ),
      replaces,
      ...(adopt.length > 0
        ? {
            adopt: adopt.map(({ importedId, rowId }) => ({
              canonicalId: importedId.slice(IMPORTED_PREFIX.length),
              actualTransactionId: rowId,
            })),
          }
        : {}),
      ...(opening !== null ? { adoptOpening: opening } : {}),
    },
  );
  if ('error' in mapped && mapped.error === 'network-failure') {
    // The answer was lost, perhaps after the server replaced. The rows stay
    // only if it did, so the replacement is never left half done.
    // Unread, the record stays `budget-written` for the next start to
    // resolve.
    const after = await readMapping(id);
    if ('error' in after) return { error: 'financial-adoption-not-undone' };
    if (after.data?.actualAccountId === actualAccountId) {
      mapped = { data: after.data };
    }
  }
  if ('error' in mapped) {
    try {
      await runMutator(() => revertReplacement(actualAccountId));
    } catch (error) {
      logger.warn('The replacement could not be put back', error);
      return { error: 'financial-adoption-not-undone' };
    }
    return mapped;
  }
  await settleConfirmed(actualAccountId);
  await forgetChecks([actualAccountId]);
  return mapped;
}

// Marks a replacement the server made; a failure leaves it for the next
// start to find, which reads the same answer from the server.
async function settleConfirmed(actualAccountId: string) {
  try {
    await confirmReplacement(actualAccountId);
  } catch (error) {
    logger.warn('The replacement could not be marked as made', error);
  }
}

/**
 * Settles a replacement this device wrote to the budget but did not hear
 * the server on (stopped, or failed to put the rows back): if the server
 * mapped the new link here it is marked made, otherwise its rows are put
 * back. The confirmed record, null when there is none or it was put back;
 * `financial-replacement-unresolved` while the server cannot be read, or
 * the rows cannot be written, leaving it as it is.
 */
async function reconcileReplacement(
  actualAccountId: string,
): Promise<FinancialResult<ReplacementRecord | null>> {
  // Its own records from before a reset or download first, so a new
  // replacement never writes over one of them unsettled.
  await adoptOrphanedReplacements();
  const record = await readReplacement(actualAccountId);
  if (!record || record.phase === 'server-confirmed') return { data: record };
  const mapping = await readMapping(record.account);
  if ('error' in mapping) return { error: 'financial-replacement-unresolved' };
  try {
    if (mapping.data?.actualAccountId === actualAccountId) {
      return { data: await confirmReplacement(actualAccountId) };
    }
    await runMutator(() => revertReplacement(actualAccountId));
    return { data: null };
  } catch (error) {
    logger.warn('A half-done replacement could not be settled', error);
    return { error: 'financial-replacement-unresolved' };
  }
}

/**
 * Undoes the last replacement in a budget account, until the new link first
 * writes there: the server maps the old link back exactly, then the rows
 * get their old import IDs again. When the server says the undo expired,
 * the replacement stays and the undo is forgotten.
 */
async function undoFinancialReplacement({
  actualAccountId,
}: {
  actualAccountId: string;
}): Promise<FinancialResult<FinancialAccountEntity>> {
  return locked(async () => {
    const settled = await reconcileReplacement(actualAccountId);
    if ('error' in settled) return settled;
    const record = settled.data;
    if (!record) return { error: 'financial-replacement-not-found' };
    // The server's step is done when the old link is mapped back here: an
    // undo stopped after it finishes with the budget's step alone.
    const back = await readMapping(record.replaces);
    let mapped: FinancialResult<FinancialAccountEntity> =
      'data' in back && back.data?.actualAccountId === actualAccountId
        ? { data: back.data }
        : await request<FinancialAccountEntity>(
            `/accounts/${encodeURIComponent(record.replaces)}/map`,
            {
              actualAccountId,
              importStartDate: null,
              offBudget: await isOffBudget(actualAccountId),
              replaces: record.account,
            },
          );
    if ('error' in mapped && mapped.error === 'network-failure') {
      const after = await readMapping(record.replaces);
      if ('error' in after) return { error: 'financial-undo-not-finished' };
      if (after.data?.actualAccountId === actualAccountId) {
        mapped = { data: after.data };
      }
    }
    if ('error' in mapped) {
      if (mapped.error === 'financial-undo-expired') {
        await runMutator(() =>
          batchMessages(() => forgetReplacement(actualAccountId)),
        );
      }
      return mapped;
    }
    try {
      await runMutator(() => undoReplacementRows(actualAccountId));
    } catch (error) {
      // The server's step stands; trying again does only this one.
      logger.warn('The undo could not put the rows back', error);
      return { error: 'financial-undo-not-finished' };
    }
    await forgetChecks([actualAccountId]);
    return mapped;
  });
}

type MapArgs = {
  id: FinancialAccountEntity['id'];
  actualAccountId: string;
  importStartDate: string | null;
  previewRevision?: string;
  adopt?: Adoption[];
  moveFrom?: string;
  /** The owner says it is not the mapped account it looks like. */
  confirmDistinct?: string;
  /** The bank account this one replaces here (W2.3 slice 4). */
  replaces?: string;
  /** In a replacement: the old rows, and opening, the preview took over. */
  replacement?: {
    adopt: ReplacementAdoption[];
    opening: string | null;
  };
};

async function mapAndAdopt({
  id,
  actualAccountId,
  importStartDate,
  previewRevision,
  adopt = [],
  moveFrom,
  confirmDistinct,
}: MapArgs): Promise<
  FinancialResult<
    FinancialAccountEntity & {
      adoption?: { adopted: string[]; skipped: string[] };
    }
  >
> {
  // The server cannot see the budget, so the local account is checked here.
  const account = await db.getAccount(actualAccountId);
  if (!account || account.tombstone) return { error: 'account-not-found' };
  if (account.closed) return { error: 'account-closed' };
  // An adoption may have to put the mapping back, so it starts only from a
  // mapping it could read.
  const read = await readMapping(id);
  if (refusesOnBudgetInvestment(account, read)) {
    return { error: 'investment-needs-off-budget' };
  }
  if (adopt.length > 0 && 'error' in read) return read;
  const before = 'data' in read ? read.data : null;
  let mapped = await request<FinancialAccountEntity>(
    `/accounts/${encodeURIComponent(id)}/map`,
    mapBody(
      actualAccountId,
      importStartDate,
      previewRevision,
      moveFrom,
      Boolean(account.offbudget),
      confirmDistinct,
    ),
  );
  if (
    adopt.length > 0 &&
    'error' in mapped &&
    mapped.error === 'network-failure'
  ) {
    // The answer was lost, perhaps after the server mapped. Ask what it
    // holds, so an adoption is never left half done. Only the mapping asked
    // for, account and start date, counts as made: the same account with
    // its old start date means the map was not.
    const after = await readMapping(id);
    if ('error' in after) return { error: 'financial-adoption-not-undone' };
    if (
      !after.data ||
      after.data.actualAccountId !== actualAccountId ||
      (after.data.importStartDate ?? null) !== importStartDate
    ) {
      return mapped;
    }
    mapped = { data: after.data };
  }
  if ('error' in mapped) return mapped;
  await forgetChecks([before?.actualAccountId ?? null, actualAccountId]);
  if (adopt.length === 0) return mapped;

  // Back to the mapping before, when the adoption does not go through.
  async function undo(error: string): Promise<{ error: string }> {
    let undone;
    if (moveFrom !== undefined) {
      undone = await request<FinancialAccountEntity>(
        `/accounts/${encodeURIComponent(id)}/map`,
        {
          actualAccountId: moveFrom,
          importStartDate: before?.importStartDate ?? null,
          moveFrom: actualAccountId,
          offBudget: await isOffBudget(moveFrom),
        },
      );
    } else if (before?.actualAccountId === actualAccountId) {
      undone = await request<FinancialAccountEntity>(
        `/accounts/${encodeURIComponent(id)}/map`,
        {
          actualAccountId,
          importStartDate: before.importStartDate,
          offBudget: await isOffBudget(actualAccountId),
        },
      );
    } else {
      undone = await requestUnmap(id);
    }
    if ('error' in undone) {
      logger.warn('The mapping could not be undone', undone.error);
      return { error: 'financial-adoption-not-undone' };
    }
    return { error };
  }

  // The plan as the server makes it now that the account is mapped: the
  // rows the adoption may give import IDs to.
  const plan = await request<LedgerPlan>('/plan', { budgetCurrency: 'USD' });
  if ('error' in plan) return undo('financial-adoption-failed');
  const planned = plan.data.upserts.map(u => u.transaction);
  let adoption = { adopted: [] as string[], skipped: [] as string[] };
  try {
    await runMutator(() =>
      batchMessages(async () => {
        adoption = await adoptRows(actualAccountId, adopt, planned);
      }),
    );
  } catch (error) {
    logger.warn('Adopting rows failed; undoing the mapping', error);
    return undo('financial-adoption-failed');
  }
  if (adoption.skipped.length > 0) return undo('financial-adoption-changed');
  return { data: { ...mapped.data, adoption } };
}

/**
 * What mapping a bank account would plan for it, before anything is saved
 * (W2.3, plans/w2-3-history.md): its rows, its opening, and a revision the
 * mapping can send back, with a summary by month, the overlap with rows
 * already in the account, and whether that account is on Actual's own bank
 * sync. `actualAccountId` null previews a new budget account, under an ID no
 * account here has; the revision does not depend on it. Writes nothing.
 */
async function previewFinancialAccount({
  id,
  actualAccountId,
  importStartDate,
  confirmDistinct,
  replaces,
}: {
  id: FinancialAccountEntity['id'];
  actualAccountId: string | null;
  importStartDate: string | null;
  /** The owner says it is not the mapped account it looks like. */
  confirmDistinct?: string;
  /** The bank account this one would replace here (W2.3 slice 4). */
  replaces?: string;
}): Promise<FinancialResult<HistoryPreview>> {
  // A replacement is of a budget account that exists.
  if (replaces !== undefined && actualAccountId === null) {
    return { error: 'invalid-financial-replacement' };
  }
  if (actualAccountId !== null) {
    const account = await db.getAccount(actualAccountId);
    if (!account || account.tombstone) return { error: 'account-not-found' };
    if (account.closed) return { error: 'account-closed' };
    if (
      !account.offbudget &&
      refusesOnBudgetInvestment(account, await readMapping(id))
    ) {
      return { error: 'investment-needs-off-budget' };
    }
  }
  const preview = await request<MappingPreview>(
    `/accounts/${encodeURIComponent(id)}/preview`,
    {
      actualAccountId: actualAccountId ?? uuidv4(),
      importStartDate,
      budgetCurrency: 'USD',
      ...(confirmDistinct ? { confirmDistinct } : {}),
      ...(replaces !== undefined ? { replaces } : {}),
    },
  );
  if ('error' in preview) return preview;
  if (replaces !== undefined && actualAccountId !== null) {
    const { replaced } = preview.data;
    // A server older than slice 4 M2b cannot say which rows are the old
    // link's, so it cannot be told what to take over.
    if (!replaced) return { error: 'financial-replacement-unsupported' };
    const sorted = await sortReplacement(
      actualAccountId,
      preview.data.upserts.map(u => u.transaction),
      replaced.rows,
    );
    const taken = new Set([
      ...sorted.adopt.map(a => a.importedId),
      ...sorted.choose.map(c => c.importedId),
    ]);
    // The old opening row takes the new link's opening.
    const opening = preview.data.openings.length > 0 ? replaced.opening : null;
    const rest = {
      ...preview.data,
      upserts: preview.data.upserts.filter(
        u => !taken.has(u.transaction.imported_id),
      ),
      openings: opening === null ? preview.data.openings : [],
    };
    return {
      data: {
        ...preview.data,
        ...(await describeHistory(actualAccountId, rest)),
        replacement: {
          replaces,
          ...sorted,
          opening,
          // Above the row limit the budget keeps no undo, and this device
          // never asks for the server's.
          // The most rows it can take over: each choice takes one.
          undo: keepsUndoFor(sorted.adopt.length + sorted.choose.length)
            ? replaced.undo
            : 'none',
        },
      },
    };
  }
  // Read only: the summary, and what is already in the account.
  return {
    data: {
      ...preview.data,
      ...(await describeHistory(actualAccountId, preview.data)),
    },
  };
}

/**
 * Fills a new budget account from a bank account. The server maps it first,
 * under an ID made here, and the account is created only once that worked,
 * so a refused or failed request leaves no empty account behind. It starts
 * at a zero balance: its rows from the start date make up the balance, which
 * differs from the bank's until reconciliation exists.
 */
const OFF_BUDGET_TYPES: ReadonlySet<FinancialAccountEntity['type']> = new Set([
  'investment',
  'loan',
]);

/**
 * Whether this bank account filled an account of this budget before: a row
 * with one of its import IDs is here, deleted or not. An account unmapped
 * before the server recorded that choice is known by it.
 */
async function wasFilledBefore(
  id: FinancialAccountEntity['id'],
): Promise<FinancialResult<boolean>> {
  const preview = await request<MappingPreview>(
    `/accounts/${encodeURIComponent(id)}/preview`,
    {
      actualAccountId: uuidv4(),
      importStartDate: null,
      budgetCurrency: 'USD',
    },
  );
  if ('error' in preview) return preview;
  const importIds = [
    ...preview.data.upserts.map(upsert => upsert.transaction.imported_id),
    ...preview.data.openings.map(opening => opening.transaction.imported_id),
  ];
  for (let start = 0; start < importIds.length; start += 500) {
    const some = importIds.slice(start, start + 500);
    const row = await db.first<{ id: string }>(
      `SELECT id FROM transactions
       WHERE financial_id IN (${some.map(() => '?').join(',')}) LIMIT 1`,
      some,
    );
    if (row) return { data: true };
  }
  return { data: false };
}

async function mapFinancialAccountToNew({
  id,
  name,
  importStartDate,
  previewRevision,
  moveFrom,
  confirmDistinct,
  onlyUndecided = false,
}: {
  id: FinancialAccountEntity['id'];
  name: string;
  importStartDate: string | null;
  previewRevision?: string;
  /** The budget account it fills now: a move, in one server call. */
  moveFrom?: string;
  /** The owner says it is not the mapped account it looks like. */
  confirmDistinct?: string;
  /**
   * The app adds it by itself: refused once a person decided about it, on
   * any device, which the server checks as it maps.
   */
  onlyUndecided?: boolean;
}): Promise<FinancialResult<FinancialAccountEntity>> {
  const trimmed = name.trim();
  if (!trimmed) return { error: 'invalid-account-name' };
  if (onlyUndecided) {
    const earlier = await wasFilledBefore(id);
    if ('error' in earlier) return earlier;
    if (earlier.data) {
      // Recorded, so it is not asked again and counts as the choice it was.
      await requestUnmap(id);
      return { error: 'financial-account-decided' };
    }
  }
  const actualAccountId = uuidv4();
  // A move may have to go back, so it starts only from a mapping it could
  // read.
  const read = await readMapping(id);
  if (moveFrom !== undefined && 'error' in read) return read;
  const before = 'data' in read ? read.data : null;
  let mapped = await request<FinancialAccountEntity>(
    `/accounts/${encodeURIComponent(id)}/map`,
    {
      ...mapBody(
        actualAccountId,
        importStartDate,
        previewRevision,
        moveFrom,
        // The account made here is off budget for an investment account
        // (OFF_BUDGET_TYPES), the only kind the server checks.
        true,
        confirmDistinct,
      ),
      ...(onlyUndecided ? { onlyUndecided } : {}),
    },
  );
  if ('error' in mapped && mapped.error === 'network-failure') {
    // The answer was lost, perhaps after the server mapped. The ID was made
    // here, so finding it there means the account is still to be created.
    const after = await readMapping(id);
    if ('data' in after && after.data?.actualAccountId === actualAccountId) {
      mapped = { data: after.data };
    }
  }
  if ('error' in mapped) return mapped;
  // Investments and loans are tracked off budget, as Actual suggests for
  // them; everything else is spending money.
  const offBudget = OFF_BUDGET_TYPES.has(mapped.data.type);
  try {
    // Only the local writes hold the mutator, not the server round trip.
    await runMutator(() =>
      batchMessages(async () => {
        await db.insertAccount({
          id: actualAccountId,
          name: trimmed,
          offbudget: offBudget ? 1 : 0,
          closed: 0,
        });
        await db.insertPayee({ name: '', transfer_acct: actualAccountId });
      }),
    );
  } catch (error) {
    // Best effort: leave no mapping to an account that is not here; a move
    // goes back where it was. If the response to the map itself was lost,
    // the screen shows the mapping to a missing account, and choosing again
    // fixes it.
    if (moveFrom === undefined) {
      await requestUnmap(id);
    } else {
      await request<FinancialAccountEntity>(
        `/accounts/${encodeURIComponent(id)}/map`,
        {
          actualAccountId: moveFrom,
          importStartDate: before?.importStartDate ?? null,
          moveFrom: actualAccountId,
          offBudget: await isOffBudget(moveFrom),
        },
      );
    }
    throw error;
  }
  await forgetChecks([before?.actualAccountId ?? null]);
  return mapped;
}

/**
 * Stops filling a budget account from this bank account. Rows it already
 * wrote stay as the user's own.
 */
async function unmapFinancialAccount({
  id,
}: {
  id: FinancialAccountEntity['id'];
}): Promise<FinancialResult<FinancialAccountEntity>> {
  const before = await mappedAccount(id);
  const unmapped = await requestUnmap(id);
  if ('data' in unmapped) await forgetChecks([before]);
  return unmapped;
}

function requestUnmap(id: FinancialAccountEntity['id']) {
  return request<FinancialAccountEntity>(
    `/accounts/${encodeURIComponent(id)}/unmap`,
    {},
  );
}

export type FinancialSyncResult = {
  refresh: BankRefresh;
  ledger: LedgerSyncResult;
};

/**
 * Pulls fresh activity from every bank connection, then brings the budget to
 * the server's ledger plan. A failed refresh does not stop the budget update:
 * the plan reflects whatever the server already stored.
 */
async function runSync({
  refresh: shouldRefresh = true,
}: { refresh?: boolean } = {}): Promise<FinancialResult<FinancialSyncResult>> {
  const current = await session();
  if ('error' in current) return current;
  // After a decision in the review queue only the plan changed: no bank
  // refresh, so the budget follows the click at once.
  const refresh: BankRefresh = shouldRefresh
    ? await refreshBanks(current)
    : { configured: true, refreshed: 0, failed: [] };

  // A replacement left half done is settled first, so its rows are not
  // held as missing (one the server cannot be read on waits).
  await adoptOrphanedReplacements();
  for (const { account, record } of await listReplacements()) {
    if (record.phase === 'budget-written') await reconcileReplacement(account);
  }

  // Amounts are planned in the budget's currency; Big Money budgets are USD
  // until a currency setting exists.
  const plan = await request<LedgerPlan>('/plan', { budgetCurrency: 'USD' });
  if ('error' in plan) return plan;

  // Open transaction lists and balances refresh on this event, as they do
  // after Actual's own bank sync.
  function announceChanges() {
    connection.send('sync-event', {
      type: 'success',
      tables: ['transactions', 'accounts'],
    });
  }

  try {
    const ledger = await applyLedgerPlan(
      plan.data,
      async (acknowledgement: LedgerAcknowledgement) => {
        // Throwing here leaves the written rows unacknowledged; the next sync
        // finds them by import ID and acknowledges them without rewriting.
        await post(
          current.server.FINANCIAL_SERVER + '/acknowledge',
          acknowledgement,
          current.headers,
        );
        // The server ended those replacements' undo with this.
        // The server ended those replacements' undo with this. It counts
        // as acknowledged even when this fails: the server's undo is gone,
        // and an undo asked later is refused as expired.
        try {
          await endReplacementsWrittenBy(acknowledgement, plan.data.deletions);
        } catch {
          logger.warn('financial-replacement-end-failed');
        }
      },
    );
    return { data: { refresh, ledger } };
  } catch (error) {
    // Only the acknowledgement makes a request here, after the budget writes:
    // the budget is consistent and the next sync finishes the job.
    if (error instanceof PostError) {
      return { error: 'financial-sync-incomplete' };
    }
    throw error;
  } finally {
    // Rows may have been written even when the run stopped partway.
    announceChanges();
  }
}

/**
 * The account set against the bank balance from its last sync. Read from
 * the budget alone, so it follows the user's edits without a request.
 */
async function getBankBalanceCheck({ accountId }: { accountId: string }) {
  return readBankBalanceCheck(accountId);
}

let running: Promise<unknown> | null = null;

// One sync at a time on this device: two overlapping runs would both see a
// planned row as missing and both add it.
async function syncFinancialLedger(
  options: { refresh?: boolean } = {},
): Promise<FinancialResult<FinancialSyncResult>> {
  if (running) return { error: 'financial-sync-in-progress' };
  const run = runSync(options);
  running = run;
  try {
    return await run;
  } finally {
    running = null;
  }
}

/**
 * The review queue's refunds and repayments (W2.2 slice 2): the server's
 * proposals and undecided automatic matches, as they stand in this budget.
 */
async function getRefundReview(): Promise<FinancialResult<RefundReviewItem[]>> {
  const entries = await request<RefundReviewEntry[]>('/refunds', {});
  if ('error' in entries) return entries;
  return { data: await reviewRefunds(entries.data) };
}

/**
 * Records the user's decision on a refund match, then brings the budget to
 * the new plan (gives the inflow the purchase's category, or its own back)
 * without a bank refresh. The decision stands even when that sync cannot
 * run now; the next one applies it.
 */
async function decideRefund({
  matchId,
  revision,
  decision,
}: {
  matchId: string;
  revision: number;
  decision: RefundDecision;
}): Promise<
  FinancialResult<{
    revision: number;
    applied: boolean;
    held: RefundHeldReason | null;
  }>
> {
  const decided = await request<{ revision: number }>('/refunds/decide', {
    matchId,
    revision,
    decision,
  });
  if ('error' in decided) return decided;
  const synced = await syncFinancialLedger({ refresh: false });
  return {
    data: {
      revision: decided.data.revision,
      applied: 'data' in synced,
      held: refundHeld(synced, matchId),
    },
  };
}

// Why the budget did not apply a match after its sync, if it held it: the
// review shows a user's match only while it waits for them, so the message
// says it instead.
function refundHeld(
  synced: FinancialResult<FinancialSyncResult>,
  matchId: string,
): RefundHeldReason | null {
  if (!('data' in synced)) return null;
  return (
    synced.data.ledger.refunds.held.find(h => h.matchId === matchId)?.reason ??
    null
  );
}

/**
 * Undo in the review queue: the decisions that put refund matches back as
 * they were, in order, then one sync. A refused first step changes nothing
 * and is the error; a refused later step stops there, and the steps before
 * it stand (`incomplete` names the refusal).
 */
async function undoRefund({ steps }: { steps: RefundUndoStep[] }): Promise<
  FinancialResult<{
    applied: boolean;
    held: RefundHeldReason | null;
    incomplete: string | null;
  }>
> {
  let incomplete: string | null = null;
  for (const [index, step] of steps.entries()) {
    const decided = await request<{ revision: number }>('/refunds/decide', {
      matchId: step.matchId,
      revision: step.revision,
      decision: step.decision,
    });
    if ('error' in decided) {
      if (index === 0) return decided;
      incomplete = decided.error;
      break;
    }
  }
  const synced = await syncFinancialLedger({ refresh: false });
  return {
    data: {
      applied: 'data' in synced,
      held: steps[0] ? refundHeld(synced, steps[0].matchId) : null,
      incomplete,
    },
  };
}

/** "Pays back…": the purchases a bank inflow could pay back. */
async function getRefundCandidates({
  inflowId,
}: {
  inflowId: string;
}): Promise<FinancialResult<RefundCandidate[]>> {
  const found = await refundCandidates(inflowId);
  return found ? { data: found } : { error: 'financial-refund-not-bank-row' };
}

/**
 * "Pays back…": the user matches a bank inflow to a purchase. The server
 * records it by its own IDs (from the rows' import IDs), then the budget
 * follows as for a decision.
 */
async function pickRefund({
  purchaseId,
  inflowId,
}: {
  purchaseId: string;
  inflowId: string;
}): Promise<
  FinancialResult<{
    matchId: string;
    revision: number;
    applied: boolean;
    held: RefundHeldReason | null;
    /** What takes the pick back, in order; empty when it changed nothing. */
    undo: RefundUndoStep[];
  }>
> {
  const ids = await db.all<{ id: string; imported_id: string | null }>(
    `SELECT id, imported_id FROM v_transactions_internal
      WHERE id IN (?, ?) AND tombstone = 0`,
    [purchaseId, inflowId],
  );
  const serverId = (id: string) => {
    const imported = ids.find(r => r.id === id)?.imported_id;
    return imported?.startsWith('big-money:') &&
      !imported.startsWith('big-money:opening:')
      ? imported.slice('big-money:'.length)
      : null;
  };
  const purchase = serverId(purchaseId);
  const inflow = serverId(inflowId);
  if (!purchase || !inflow) return { error: 'financial-refund-not-bank-row' };
  const picked = await request<{
    id: string;
    revision: number;
    undo?: RefundUndoStep[];
  }>('/refunds/pick', { purchaseId: purchase, inflowId: inflow });
  if ('error' in picked) return picked;
  const synced = await syncFinancialLedger({ refresh: false });
  return {
    data: {
      matchId: picked.data.id,
      revision: picked.data.revision,
      applied: 'data' in synced,
      held: refundHeld(synced, picked.data.id),
      undo: picked.data.undo ?? [],
    },
  };
}

/**
 * The held list (W2.3 slice 2): the bank transactions the sync would hold
 * back if it ran now, from the server's latest plan and the budget as it
 * is, for every account or one. Writes nothing; an unreadable plan is an
 * error, never an empty list.
 */
async function getHeldReview({
  accountId = null,
}: {
  accountId?: string | null;
} = {}): Promise<FinancialResult<HeldReview>> {
  const plan = await request<LedgerPlan>('/plan', { budgetCurrency: 'USD' });
  if ('error' in plan) return plan;
  return {
    data: {
      asOf: new Date().toISOString(),
      rows: await readHeld(plan.data, accountId),
    },
  };
}

/**
 * The review queue's transfers (W2.2 PR 4): the server's proposals and
 * undecided links, as they stand in this budget.
 */
async function getTransferReview(): Promise<
  FinancialResult<TransferReviewItem[]>
> {
  const entries = await request<TransferReviewEntry[]>('/transfers', {});
  if ('error' in entries) return entries;
  return { data: await reviewTransfers(entries.data) };
}

type DecideArgs = {
  matchId: string;
  revision: number;
  decision: TransferDecision;
};

/**
 * Records the user's decision on the server, then brings the budget to the
 * new plan (links or unlinks the rows) without a bank refresh. The decision
 * stands even when that sync cannot run now; the next one applies it.
 */
async function decideTransfer({
  matchId,
  revision,
  decision,
}: DecideArgs): Promise<
  FinancialResult<{ revision: number; applied: boolean }>
> {
  const decided = await request<{ revision: number }>('/transfers/decide', {
    matchId,
    revision,
    decision,
  });
  if ('error' in decided) return decided;
  const synced = await syncFinancialLedger({ refresh: false });
  return {
    data: { revision: decided.data.revision, applied: 'data' in synced },
  };
}

/**
 * D4: two bank rows of a transfer within one budget account cannot be
 * linked. The user gives both one category, or deletes both; the match is
 * then decided (linked by the user, which the plan never lists within one
 * account), so it leaves the review queue.
 */
async function combineTransfer({
  matchId,
  revision,
  action,
}: {
  matchId: string;
  revision: number;
  action: { kind: 'categorize'; category: string } | { kind: 'delete' };
}): Promise<FinancialResult<null>> {
  // The rows come from the server's match and this budget, not the screen:
  // both sides of this match, still in one account, neither reconciled nor
  // split.
  const entries = await request<TransferReviewEntry[]>('/transfers', {});
  if ('error' in entries) return entries;
  const entry = entries.data.find(e => e.matchId === matchId);
  if (!entry) return { error: 'financial-transfer-not-found' };
  if (entry.revision !== revision) {
    return { error: 'financial-transfer-changed' };
  }
  const [item] = await reviewTransfers([entry]);
  if (item?.state.kind !== 'same-account') {
    return { error: 'financial-transfer-not-one-account' };
  }
  const rows = [item.out.id, item.in.id];
  const decided = await request<{ revision: number }>('/transfers/decide', {
    matchId,
    revision,
    decision: { kind: 'link' },
  });
  if ('error' in decided) return decided;
  try {
    await runMutator(() =>
      batchMessages(async () => {
        await batchUpdateTransactions(
          action.kind === 'delete'
            ? { deleted: rows.map(id => ({ id })) }
            : {
                updated: rows.map(id => ({ id, category: action.category })),
              },
        );
      }),
    );
  } catch {
    // The rows are as they were: put the match back too, so the pair stays
    // in the review queue to try again.
    const restored = await request('/transfers/decide', {
      matchId,
      revision: decided.data.revision,
      decision: {
        kind: 'restore',
        status: entry.status,
        decidedBy: entry.decidedBy,
      },
    });
    if ('error' in restored) {
      // The match stays decided while the rows are unchanged: it is out of
      // the review queue until the user puts it back (Undo is not offered
      // for a combine), so they are told.
      logger.error('Transfer combine: could not restore the match', {
        matchId,
        error: restored.error,
      });
      return { error: 'financial-transfer-restore-failed' };
    }
    return { error: 'financial-transfer-combine-failed' };
  }
  return { data: null };
}

export const app = createApp<FinancialHandlers>();
app.method('financial-accounts-get', getFinancialAccounts);
app.method('financial-account-map', mapFinancialAccount);
app.method('financial-account-preview', previewFinancialAccount);
app.method('financial-account-replace-undo', undoFinancialReplacement);
// Not undoable: undo would remove the account here but not the server's
// mapping to it. Unmapping is the way back. Not a mutator: it runs its own
// for the local writes, after the server answered.
app.method('financial-account-map-new', mapFinancialAccountToNew);
app.method('financial-account-unmap', unmapFinancialAccount);
app.method('financial-sync', syncFinancialLedger);
app.method('financial-balance-check', getBankBalanceCheck);
app.method('financial-transfers-review', getTransferReview);
app.method('financial-held-review', getHeldReview);
app.method('financial-transfer-decide', decideTransfer);
app.method('financial-transfer-combine', combineTransfer);
app.method('financial-refunds-review', getRefundReview);
app.method('financial-refund-decide', decideRefund);
app.method('financial-refund-undo', undoRefund);
app.method('financial-refund-candidates', getRefundCandidates);
app.method('financial-refund-pick', pickRefund);
app.method('portfolio-overview-get', getPortfolioOverview);
app.method('portfolio-holdings-get', getPortfolioHoldings);
app.method('portfolio-account-get', getPortfolioAccount);
app.method('portfolio-holding-get', getPortfolioHolding);
app.method('portfolio-fixture-load', loadPortfolioFixture);
app.method('equity-overview-get', getEquityOverview);
app.method('equity-company-save', saveEquityCompany);
app.method('equity-company-remove', removeEquityCompany);
app.method('equity-grant-save', saveEquityGrant);
app.method('equity-grant-remove', removeEquityGrant);
app.method('equity-document-add', addEquityDocument);
app.method('equity-document-get', getEquityDocument);
app.method('equity-document-remove', removeEquityDocument);
app.method('alerts-get', getAlerts);
app.method('alerts-mark-read', markAlertsRead);
app.method('alerts-dismiss', dismissAlerts);
app.method('alerts-budget-report', reportBudgetAlerts);
app.method('alerts-bills-report', reportBillAlerts);
app.method('alerts-held-report', reportHeldAlerts);
app.method('alerts-settings-get', getAlertSettings);
app.method('alerts-settings-set', setAlertSettings);
app.method('alerts-channels-get', getAlertChannels);
app.method('alerts-channel-add', addAlertChannel);
app.method('alerts-channel-key', replaceAlertChannelKey);
app.method('alerts-channel-test', testAlertChannel);
app.method('alerts-channel-remove', removeAlertChannel);
app.method('bank-connections-get', getBankConnections);
app.method('bank-freshness-get', getBankFreshness);
app.method('bank-connection-link-scope', getBankConnectionLinkScope);
app.method('bank-connection-link', startBankConnectionLink);
app.method('bank-connection-link-complete', completeBankConnectionLink);
app.method('bank-connection-refresh', refreshBankConnection);
app.method('bank-connection-load-history', loadBankConnectionHistory);
app.method('bank-connection-add-investments', addBankConnectionInvestments);
app.method('bank-connection-remove', removeBankConnection);
