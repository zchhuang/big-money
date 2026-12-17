import type {
  LedgerAcknowledgement,
  LedgerRefundOutcome,
  LedgerTransferOutcome,
  TransferDecision,
} from '@actual-app/core/types/models';
import type { Request, Response } from 'express';
import express from 'express';

import { logUnexpected } from '#logging/errors';
import {
  requireActiveFileMiddleware,
  requireProfileBudgetMiddleware,
  requireProfileMiddleware,
  validateSessionMiddleware,
} from '#util/middlewares';

import type { AdoptedRow } from './models';
import type { createFinancialService } from './service';

type FinancialService = ReturnType<typeof createFinancialService>;
// Returns the request's profile's store, or null when the server has no
// financial encryption key configured.
export type OpenFinancialStore = (profileId: string) => FinancialService | null;

const statusByReason: Readonly<Record<string, number>> = {
  'financial-account-not-found': 404,
  'financial-portfolio-account-not-investment': 404,
  'financial-portfolio-holding-not-found': 404,
  'financial-budget-not-active': 404,
  'financial-account-already-mapped': 409,
  'financial-account-decided': 409,
  'financial-preview-changed': 409,
  'financial-mapping-changed': 409,
  'investment-needs-off-budget': 409,
  'financial-account-looks-mapped': 409,
  'financial-replace-mismatch': 409,
  'financial-adoption-mismatch': 409,
  'financial-replace-investment': 409,
  'invalid-financial-adoption': 400,
  'financial-distinct-changed': 409,
  'financial-undo-expired': 409,
  'financial-account-not-mapped': 404,
  'financial-transaction-not-found': 404,
  'financial-transaction-already-mapped': 409,
  'financial-transaction-not-removed': 409,
  'financial-transaction-not-in-budget': 404,
  'financial-transfer-not-found': 404,
  'financial-transfer-changed': 409,
  'financial-transfer-conflict': 409,
  'financial-transfer-decision-not-allowed': 409,
  'financial-refund-not-found': 404,
  'financial-refund-changed': 409,
  'financial-refund-conflict': 409,
  'financial-refund-decision-not-allowed': 409,
  'financial-refund-pick-not-allowed': 409,
  'financial-refund-over-purchase': 409,
};
// The server's limit per acknowledgement; the app sends larger ones in
// batches.
const MAX_ACKNOWLEDGEMENTS = 10_000;
// A store that cannot be opened (an unreadable key, say) is a configuration
// problem, reported like a missing key rather than as an internal failure.
function open(openStore: OpenFinancialStore, profileId: string, res: Response) {
  let store;
  try {
    store = openStore(profileId);
  } catch (error) {
    logUnexpected('financial', error);
    res
      .status(503)
      .send({ status: 'error', reason: 'financial-invalid-configuration' });
    return null;
  }
  if (!store) {
    res
      .status(503)
      .send({ status: 'error', reason: 'financial-not-configured' });
  }
  return store;
}
function isOptionalDate(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}
function isStartDate(value: unknown): value is string | null | undefined {
  return value === undefined || isOptionalDate(value);
}
function isString(value: unknown): value is string {
  return typeof value === 'string';
}
function isBudgetCurrency(value: unknown): value is string {
  return isString(value) && /^[A-Z]{3}$/.test(value);
}
const DECIDERS = ['automatic', 'user', 'source-changed'];
function parseDecision(
  body: unknown,
  invalid = 'invalid-financial-transfer-decision',
): {
  matchId: string;
  revision: number;
  decision: TransferDecision;
} {
  const { matchId, revision, decision } = (body ?? {}) as Record<
    string,
    unknown
  >;
  const kind = (decision as Record<string, unknown> | null)?.kind;
  const valid =
    isString(matchId) &&
    Number.isSafeInteger(revision) &&
    typeof decision === 'object' &&
    decision !== null &&
    (kind === 'link' ||
      kind === 'reject' ||
      (kind === 'restore' &&
        ['proposed', 'linked'].includes(
          String((decision as Record<string, unknown>).status),
        ) &&
        DECIDERS.includes(
          String((decision as Record<string, unknown>).decidedBy),
        )));
  if (!valid) throw new Error(invalid);
  const parsed = decision as TransferDecision;
  return {
    matchId,
    revision: revision as number,
    decision:
      parsed.kind === 'restore'
        ? {
            kind: 'restore',
            status: parsed.status,
            decidedBy: parsed.decidedBy,
          }
        : { kind: parsed.kind },
  };
}
function parseAcknowledgement(body: unknown): LedgerAcknowledgement {
  const transactions: unknown =
    typeof body === 'object' && body !== null && 'transactions' in body
      ? body.transactions
      : undefined;
  const removals: unknown =
    typeof body === 'object' && body !== null && 'removals' in body
      ? body.removals
      : undefined;
  // Optional: apps older than W2.2 send none.
  const openings: unknown =
    typeof body === 'object' && body !== null && 'openings' in body
      ? body.openings
      : [];
  // Optional: apps older than W5.1 M2 send none.
  const valuations: unknown =
    typeof body === 'object' && body !== null && 'valuations' in body
      ? body.valuations
      : [];
  // Optional: apps older than transfer matching send none.
  const transfers: unknown =
    typeof body === 'object' && body !== null && 'transfers' in body
      ? body.transfers
      : [];
  // Optional: apps older than refund matching send none.
  const refunds: unknown =
    typeof body === 'object' && body !== null && 'refunds' in body
      ? body.refunds
      : [];
  if (
    !Array.isArray(transactions) ||
    !Array.isArray(removals) ||
    !Array.isArray(openings) ||
    !Array.isArray(valuations) ||
    !Array.isArray(transfers) ||
    !Array.isArray(refunds) ||
    transactions.length +
      removals.length +
      openings.length +
      valuations.length +
      transfers.length +
      refunds.length >
      MAX_ACKNOWLEDGEMENTS ||
    !removals.every(isString)
  ) {
    throw new Error('invalid-acknowledgement');
  }
  return {
    transactions: transactions.map((entry: unknown) => {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        !('canonicalId' in entry) ||
        !('actualTransactionId' in entry) ||
        !isString(entry.canonicalId) ||
        !isString(entry.actualTransactionId)
      ) {
        throw new Error('invalid-acknowledgement');
      }
      return {
        canonicalId: entry.canonicalId,
        actualTransactionId: entry.actualTransactionId,
      };
    }),
    removals,
    openings: openings.map((entry: unknown) => {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        !('financialAccountId' in entry) ||
        !('actualTransactionId' in entry) ||
        !isString(entry.financialAccountId) ||
        !isString(entry.actualTransactionId)
      ) {
        throw new Error('invalid-acknowledgement');
      }
      return {
        financialAccountId: entry.financialAccountId,
        actualTransactionId: entry.actualTransactionId,
      };
    }),
    valuations: valuations.map((entry: unknown) => {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        !('financialAccountId' in entry) ||
        !('month' in entry) ||
        !('actualTransactionId' in entry) ||
        !isString(entry.financialAccountId) ||
        !isString(entry.month) ||
        !isString(entry.actualTransactionId)
      ) {
        throw new Error('invalid-acknowledgement');
      }
      return {
        financialAccountId: entry.financialAccountId,
        month: entry.month,
        actualTransactionId: entry.actualTransactionId,
      };
    }),
    transfers: transfers.map((entry: unknown) => {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        !('matchId' in entry) ||
        !('revision' in entry) ||
        !('outcome' in entry) ||
        !isString(entry.matchId) ||
        typeof entry.revision !== 'number' ||
        !Number.isSafeInteger(entry.revision) ||
        !isTransferOutcome(entry.outcome)
      ) {
        throw new Error('invalid-acknowledgement');
      }
      return {
        matchId: entry.matchId,
        revision: entry.revision,
        outcome: entry.outcome,
      };
    }),
    refunds: refunds.map((entry: unknown) => {
      if (
        typeof entry !== 'object' ||
        entry === null ||
        !('matchId' in entry) ||
        !('revision' in entry) ||
        !('outcome' in entry) ||
        !isString(entry.matchId) ||
        typeof entry.revision !== 'number' ||
        !Number.isSafeInteger(entry.revision) ||
        (entry.outcome !== 'applied' && entry.outcome !== 'unapplied')
      ) {
        throw new Error('invalid-acknowledgement');
      }
      return {
        matchId: entry.matchId,
        revision: entry.revision,
        outcome: entry.outcome satisfies LedgerRefundOutcome,
      };
    }),
  };
}
const TRANSFER_OUTCOMES: readonly LedgerTransferOutcome[] = [
  'linked',
  'unlinked',
  'unlinked-by-user',
];
function isTransferOutcome(value: unknown): value is LedgerTransferOutcome {
  return TRANSFER_OUTCOMES.some(outcome => outcome === value);
}
// Pairs of a canonical transaction and a budget row, or absent.
function optionalAdoption(value: unknown): AdoptedRow[] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    !value.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        'canonicalId' in item &&
        'actualTransactionId' in item &&
        typeof item.canonicalId === 'string' &&
        typeof item.actualTransactionId === 'string',
    )
  ) {
    throw new Error('invalid-financial-adoption');
  }
  return value.map(({ canonicalId, actualTransactionId }) => ({
    canonicalId,
    actualTransactionId,
  }));
}
// A replacement's old financial account, when one is sent.
function optionalAccountId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new Error('invalid-financial-account-id');
  }
  return value;
}
// The owner's "This is a different account": the account it was shown to
// look like, or absent.
function optionalConfirmation(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new Error('invalid-financial-confirmation');
  }
  return value;
}
function failure(error: unknown, res: Response) {
  const reason = error instanceof Error ? error.message : '';
  if (reason.startsWith('invalid-')) {
    res.status(400).send({ status: 'error', reason });
  } else if (statusByReason[reason]) {
    res.status(statusByReason[reason]).send({ status: 'error', reason });
  } else {
    logUnexpected('financial', error);
    res
      .status(500)
      .send({ status: 'error', reason: 'financial-operation-failed' });
  }
}

/**
 * Whether this server may load invented fixture data: a development or e2e
 * server (NODE_ENV `development` or `test`). A deployment sets neither; an
 * unset NODE_ENV is a deployment too.
 */
export function allowsFixtureData(env = process.env) {
  return env.NODE_ENV === 'development' || env.NODE_ENV === 'test';
}

export function createFinancialRouter(
  openStore: OpenFinancialStore,
  { fixtureData = false }: { fixtureData?: boolean } = {},
) {
  const router = express.Router();
  router.use(validateSessionMiddleware);
  router.use(requireProfileMiddleware);
  router.use(requireActiveFileMiddleware);
  router.use(requireProfileBudgetMiddleware);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  function route(
    path: string,
    action: (req: Request, store: FinancialService, fileId: string) => unknown,
  ) {
    router.post(path, (req, res) => {
      const store = open(openStore, res.locals.profileId, res);
      if (!store) return;
      try {
        res.send({
          status: 'ok',
          data: action(req, store, res.locals.fileId) ?? null,
        });
      } catch (error) {
        failure(error, res);
      }
    });
  }

  route('/accounts', (_req, store, fileId) => store.accountList(fileId));
  route('/accounts/:id/map', (req, store, fileId) => {
    const actualAccountId: unknown = req.body?.actualAccountId;
    const importStartDate: unknown = req.body?.importStartDate;
    if (typeof actualAccountId !== 'string') {
      throw new Error('invalid-actual-account-id');
    }
    // Left out only to undo a replacement (the service checks that).
    if (!isStartDate(importStartDate)) {
      throw new Error('invalid-financial-date');
    }
    // A preview the user confirmed: its revision, and the currency it was
    // planned in. Both or neither.
    const previewRevision: unknown = req.body?.previewRevision;
    const budgetCurrency: unknown = req.body?.budgetCurrency;
    // A move: the Actual account it is mapped to now (one atomic call).
    const moveFrom: unknown = req.body?.moveFrom;
    if (moveFrom !== undefined && typeof moveFrom !== 'string') {
      throw new Error('invalid-actual-account-id');
    }
    // Whether the budget account is off budget, which only the app can see.
    const offBudget: unknown = req.body?.offBudget;
    if (offBudget !== undefined && typeof offBudget !== 'boolean') {
      throw new Error('invalid-off-budget');
    }
    const onlyUndecided: unknown = req.body?.onlyUndecided;
    if (onlyUndecided !== undefined && typeof onlyUndecided !== 'boolean') {
      throw new Error('invalid-only-undecided');
    }
    const replaces = optionalAccountId(req.body?.replaces);
    const confirmDistinct = optionalConfirmation(req.body?.confirmDistinct);
    // The budget rows a replacement takes over (the service checks they
    // are the new account's, and only in a replacement).
    const adopt = optionalAdoption(req.body?.adopt);
    const adoptOpening: unknown = req.body?.adoptOpening;
    if (adoptOpening !== undefined && typeof adoptOpening !== 'string') {
      throw new Error('invalid-financial-adoption');
    }
    if (previewRevision === undefined && budgetCurrency !== undefined) {
      throw new Error('invalid-preview-revision');
    }
    if (previewRevision !== undefined) {
      if (
        !isString(previewRevision) ||
        !/^[0-9a-f]{64}$/.test(previewRevision)
      ) {
        throw new Error('invalid-preview-revision');
      }
      if (!isBudgetCurrency(budgetCurrency)) {
        throw new Error('invalid-budget-currency');
      }
    }
    return store.mapAccount(
      String(req.params.id),
      fileId,
      actualAccountId,
      importStartDate,
      {
        ...(isString(previewRevision) && isBudgetCurrency(budgetCurrency)
          ? { preview: { revision: previewRevision, budgetCurrency } }
          : {}),
        ...(isString(moveFrom) ? { moveFrom } : {}),
        offBudget: offBudget === true,
        onlyUndecided: onlyUndecided === true,
        ...(replaces !== undefined ? { replaces } : {}),
        ...(confirmDistinct !== undefined ? { confirmDistinct } : {}),
        ...(adopt !== undefined ? { adopt } : {}),
        ...(typeof adoptOpening === 'string' ? { adoptOpening } : {}),
      },
    );
  });
  // What the mapping would plan, before it is made; stores nothing.
  route('/accounts/:id/preview', (req, store, fileId) => {
    const actualAccountId: unknown = req.body?.actualAccountId;
    const importStartDate: unknown = req.body?.importStartDate;
    const budgetCurrency: unknown = req.body?.budgetCurrency;
    if (typeof actualAccountId !== 'string') {
      throw new Error('invalid-actual-account-id');
    }
    // Left out only to undo a replacement (the service checks that).
    if (!isStartDate(importStartDate)) {
      throw new Error('invalid-financial-date');
    }
    if (!isBudgetCurrency(budgetCurrency)) {
      throw new Error('invalid-budget-currency');
    }
    const replaces = optionalAccountId(req.body?.replaces);
    const confirmDistinct = optionalConfirmation(req.body?.confirmDistinct);
    return store.previewMapping(
      String(req.params.id),
      fileId,
      actualAccountId,
      importStartDate,
      budgetCurrency,
      {
        ...(replaces !== undefined ? { replaces } : {}),
        ...(confirmDistinct !== undefined ? { confirmDistinct } : {}),
      },
    );
  });
  route('/accounts/:id/unmap', (req, store, fileId) =>
    store.unmapAccount(String(req.params.id), fileId),
  );
  // The portfolio screens (W5.1): every investment account valued and
  // checked against the broker, and one account's holdings and history.
  route('/portfolio/overview', (_req, store, fileId) =>
    store.portfolioOverview({ fileId }),
  );
  route('/portfolio/holdings', (_req, store, fileId) =>
    store.portfolioHoldings({ fileId }),
  );
  route('/portfolio/accounts/:id', (req, store, fileId) =>
    store.portfolioAccount(String(req.params.id), { fileId }),
  );
  route('/portfolio/holdings/:id', (req, store, fileId) =>
    store.portfolioHolding(String(req.params.id), { fileId }),
  );
  // Dev and e2e servers only (`allowsFixtureData`): loads the invented
  // demo investor into the request's profile, for `/dev/demo?portfolio`
  // in the app. Repeatable: a second load changes nothing. A deployment has
  // no such route.
  // The fixture is imported here, behind the gate, so a deployment never
  // loads it.
  if (fixtureData) {
    router.post('/dev/portfolio-fixture', async (_req, res) => {
      const store = open(openStore, res.locals.profileId, res);
      if (!store) return;
      try {
        const { demoPortfolioBatches } = await import('./portfolio/demo');
        for (const batch of demoPortfolioBatches()) store.ingestBatch(batch);
        res.send({ status: 'ok', data: null });
      } catch (error) {
        failure(error, res);
      }
    });
  }
  // The ledger plan and its acknowledgement are the coordinator's two calls:
  // read what the budget should contain, then report what was written.
  route('/plan', (req, store, fileId) => {
    const budgetCurrency: unknown = req.body?.budgetCurrency;
    if (!isBudgetCurrency(budgetCurrency)) {
      throw new Error('invalid-budget-currency');
    }
    return store.projection(fileId, budgetCurrency);
  });
  route('/acknowledge', (req, store, fileId) =>
    store.acknowledgeLedger(fileId, parseAcknowledgement(req.body)),
  );
  // The review queue's transfers, and the user's decision about one.
  route('/transfers', (_req, store, fileId) => store.transferReview(fileId));
  route('/transfers/decide', (req, store, fileId) => {
    const { matchId, revision, decision } = parseDecision(req.body);
    return store.decideTransfer(fileId, matchId, revision, decision);
  });
  // The review queue's refunds and repayments, the user's decision about
  // one, and "Pays back…": an inflow the user matches to a purchase.
  route('/refunds', (_req, store, fileId) => store.refundReview(fileId));
  route('/refunds/decide', (req, store, fileId) => {
    const { matchId, revision, decision } = parseDecision(
      req.body,
      'invalid-financial-refund-decision',
    );
    return store.decideRefund(fileId, matchId, revision, decision);
  });
  route('/refunds/pick', (req, store, fileId) => {
    const { purchaseId, inflowId } = (req.body ?? {}) as Record<
      string,
      unknown
    >;
    if (!isString(purchaseId) || !isString(inflowId)) {
      throw new Error('invalid-financial-refund-pick');
    }
    return store.pickRefund(fileId, purchaseId, inflowId);
  });
  return router;
}
