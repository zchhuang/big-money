import type {
  LedgerPlan,
  LedgerPlanTransfer,
  LedgerPlanTransferSide,
  LedgerPlanUnlink,
  LedgerPlanWalletRow,
  TransferReviewEntry,
} from '@actual-app/core/types/models';

import type {
  FinancialAccount,
  StoredFinancialTransaction,
} from '#financial/models';
import { actualAmount } from '#financial/money';

import type { TransferMatch } from './models';
import type { TransferApplied } from './repository';

// What one budget should do with the profile's transfer matches. Pure.
//
// A linked match is listed as a transfer when both of its rows are planned
// for this budget, in two different budget accounts; two bank accounts that
// feed one budget account cannot hold a transfer (D4). Every other match is
// listed as an unlink until this budget reports it undone at its revision:
// a device may have linked it without the report reaching the server, and
// only the budget can tell (it undoes only links it made).
export function transferPlan(
  plan: Pick<LedgerPlan, 'upserts'>,
  matches: readonly TransferMatch[],
  applied: ReadonlyMap<string, TransferApplied>,
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
): {
  transfers: LedgerPlanTransfer[];
  unlinks: LedgerPlanUnlink[];
  walletRows: LedgerPlanWalletRow[];
} {
  const planned = new Map(plan.upserts.map(u => [u.canonicalId, u]));
  const stored = new Map(entries.map(e => [e.value.id, e]));
  function plannedSide(id: string): LedgerPlanTransferSide | null {
    const upsert = planned.get(id);
    return upsert
      ? {
          canonicalId: id,
          actualTransactionId: upsert.actualTransactionId,
          importedId: upsert.transaction.imported_id,
          account: upsert.transaction.account,
        }
      : null;
  }
  // A side the bank may since have removed is still a row in the budget.
  function storedSide(id: string): LedgerPlanTransferSide | null {
    const entry = stored.get(id);
    const account = entry && accounts.get(entry.value.accountId);
    return entry && account?.actualAccountId
      ? {
          canonicalId: id,
          actualTransactionId: entry.actualTransactionId,
          importedId: `big-money:${id}`,
          account: account.actualAccountId,
        }
      : null;
  }

  // A funding match's in-side in the budget is the leg the match derives,
  // never the source's own row (plans/w2-2-wallets.md, milestone 2).
  function derivedLeg(match: TransferMatch): LedgerPlanTransferSide | null {
    const entry = stored.get(match.inTransactionId);
    const account = entry && accounts.get(entry.value.accountId);
    return entry && account?.actualAccountId
      ? {
          canonicalId: match.inTransactionId,
          actualTransactionId: null,
          importedId: `big-money:funding:${match.id}`,
          account: account.actualAccountId,
        }
      : null;
  }
  // The rows a linked funding match adds to the wallet: the leg the charge
  // links to (the charge's amount), the card's fee, and for unstated funding
  // the payment itself. Null when an amount cannot be written exactly.
  function derivedRows(
    match: TransferMatch,
    out: LedgerPlanTransferSide,
    leg: LedgerPlanTransferSide,
  ): LedgerPlanWalletRow[] | null {
    const funding = match.evidence.funding;
    const wallet = stored.get(match.inTransactionId)?.value;
    const charge = stored.get(match.outTransactionId)?.value;
    if (!funding || !wallet || !charge) return null;
    const row = (
      kind: LedgerPlanWalletRow['kind'],
      amount: number,
      payee: string,
    ): LedgerPlanWalletRow => {
      const importedId = `big-money:${kind}:${match.id}`;
      return {
        matchId: match.id,
        revision: match.revision,
        kind,
        importedId,
        transaction: {
          account: leg.account,
          date: wallet.date,
          amount,
          imported_id: importedId,
          imported_payee: payee,
          pending: false,
        },
      };
    };
    try {
      // From the rows as they are now, never the fee on record, so the
      // wallet's rows always add up to the payment.
      const chargeAmount = -actualAmount(charge.amount);
      const walletAmount = actualAmount(wallet.amount);
      if (funding.kind === 'card') {
        const fee = chargeAmount - walletAmount;
        // 0 < fee <= 3% of the payment, plus a cent (detection's bound).
        if (fee <= 0 || fee * 100 > walletAmount * 3 + 100) return null;
        return [
          row('funding', chargeAmount, wallet.description),
          row('fee', -fee, 'Card fee'),
        ];
      }
      if (chargeAmount !== -walletAmount) return null;
      return [
        row('funding', chargeAmount, `From ${charge.description}`),
        row('payment', walletAmount, wallet.description),
      ];
    } catch {
      return null;
    }
  }

  const transfers: LedgerPlanTransfer[] = [];
  const unlinks: LedgerPlanUnlink[] = [];
  const walletRows: LedgerPlanWalletRow[] = [];
  for (const match of matches) {
    const here = applied.get(match.id);
    const funding = match.evidence.funding;
    if (match.status === 'linked') {
      const out = plannedSide(match.outTransactionId);
      const inflow = funding
        ? derivedLeg(match)
        : plannedSide(match.inTransactionId);
      if (!out || !inflow || out.account === inflow.account) continue;
      const derived = funding ? derivedRows(match, out, inflow) : [];
      if (!derived) continue;
      walletRows.push(...derived);
      transfers.push({
        matchId: match.id,
        revision: match.revision,
        out,
        in: inflow,
        decidedBy: match.decidedBy === 'user' ? 'user' : 'automatic',
        linkedHere:
          here?.state === 'linked' && here.revision === match.revision,
        linkedAt: here?.state === 'linked' ? here.reportedAt : null,
        ...(funding ? { funding } : {}),
      });
    } else if (
      !(here?.state === 'unlinked' && here.revision === match.revision)
    ) {
      const out = storedSide(match.outTransactionId);
      const inflow = funding
        ? derivedLeg(match)
        : storedSide(match.inTransactionId);
      if (!out || !inflow || out.account === inflow.account) continue;
      unlinks.push({
        matchId: match.id,
        revision: match.revision,
        out,
        in: inflow,
        linkedHere: here?.state === 'linked',
        linkedAt: here?.state === 'linked' ? here.reportedAt : null,
        ...(funding ? { funding } : {}),
      });
    }
  }
  return { transfers, unlinks, walletRows };
}

/**
 * The matches one budget's review queue lists: every proposal, and every
 * link the user has not decided, whose two sides are mapped in the budget.
 * A pair within one budget account is listed too (D4): the review queue
 * offers to categorize or delete both rows. Pure.
 */
export function transferReview(
  matches: readonly TransferMatch[],
  applied: ReadonlyMap<string, TransferApplied>,
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
): TransferReviewEntry[] {
  const stored = new Map(entries.map(e => [e.value.id, e]));
  const byExternalId = new Map(
    entries.map(e => [`${e.value.accountId}:${e.value.externalId}`, e.value]),
  );
  // The charge as the budget has it, the leg the link would write, and the
  // wallet payment as the source reported it (its row is not the budget's
  // until the match is linked). Null when a side is not in this budget.
  function fundingEntry(
    match: TransferMatch,
    funding: NonNullable<TransferMatch['evidence']['funding']>,
  ): TransferReviewEntry | null {
    const out = side(match.outTransactionId);
    const inflow = stored.get(match.inTransactionId)?.value;
    // A card match pairs the payment's funding leg: show the payment it
    // funds. An unstated match pairs the payment itself.
    const wallet =
      inflow && funding.kind === 'card'
        ? byExternalId.get(
            `${inflow.accountId}:${inflow.externalId.replace(/:funding$/, '')}`,
          )
        : inflow;
    const walletAccount = wallet && accounts.get(wallet.accountId);
    if (!out || !wallet || !walletAccount?.actualAccountId) return null;
    let amount: number;
    try {
      amount = Math.abs(actualAmount(wallet.amount));
    } catch {
      return null;
    }
    return {
      matchId: match.id,
      revision: match.revision,
      status: 'proposed',
      decidedBy: match.decidedBy,
      signals: match.evidence.signals,
      unique: match.evidence.unique,
      out,
      in: {
        canonicalId: match.inTransactionId,
        actualTransactionId: null,
        importedId: `big-money:funding:${match.id}`,
        account: walletAccount.actualAccountId,
      },
      linkedHere: false,
      linkedAt: null,
      funding: {
        ...funding,
        wallet: { date: wallet.date, amount, description: wallet.description },
      },
    };
  }
  function side(id: string): LedgerPlanTransferSide | null {
    const entry = stored.get(id);
    const account = entry && accounts.get(entry.value.accountId);
    return entry && account?.actualAccountId
      ? {
          canonicalId: id,
          actualTransactionId: entry.actualTransactionId,
          importedId: `big-money:${id}`,
          account: account.actualAccountId,
        }
      : null;
  }
  const review: TransferReviewEntry[] = [];
  for (const match of matches) {
    const funding = match.evidence.funding;
    if (funding) {
      // A funding match waits for the user while proposed; once linked it
      // is the user's own (milestone 4).
      const entry = match.status === 'proposed' && fundingEntry(match, funding);
      if (entry) review.push(entry);
      continue;
    }
    const listed =
      match.status === 'proposed' ||
      (match.status === 'linked' && match.decidedBy !== 'user');
    if (!listed) continue;
    const out = side(match.outTransactionId);
    const inflow = side(match.inTransactionId);
    if (!out || !inflow) continue;
    review.push({
      matchId: match.id,
      revision: match.revision,
      status: match.status as TransferReviewEntry['status'],
      decidedBy: match.decidedBy,
      signals: match.evidence.signals,
      unique: match.evidence.unique,
      out,
      in: inflow,
      linkedHere:
        applied.get(match.id)?.state === 'linked' &&
        applied.get(match.id)?.revision === match.revision,
      linkedAt:
        applied.get(match.id)?.state === 'linked'
          ? (applied.get(match.id)?.reportedAt ?? null)
          : null,
    });
  }
  return review;
}
