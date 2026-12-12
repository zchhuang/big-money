import type { FinancialTransaction } from '#financial/models';

import {
  CARD_FEE_PERCENT,
  TRANSFER_WINDOW_DAYS,
  WALLET_TRANSFER_WINDOW_DAYS,
} from './models';
import type {
  TransferEvidence,
  TransferFunding,
  TransferMatch,
  TransferSignal,
  TransferStatus,
} from './models';

// Finds transfers between a profile's own accounts. Pure: the service reads
// the profile's transactions and matches, and writes what this returns.

export type NewTransferMatch = {
  outTransactionId: string;
  inTransactionId: string;
  status: Extract<TransferStatus, 'proposed' | 'linked'>;
  evidence: TransferEvidence;
};
export type TransferMatchChange = {
  id: string;
  status: TransferStatus;
  decidedBy: TransferMatch['decidedBy'];
  evidence: TransferEvidence;
};
export type TransferDetection = {
  create: NewTransferMatch[];
  change: TransferMatchChange[];
};

const DESCRIPTION_SIGNAL = /\b(transfer|xfer|payment)\b/i;
// Shorter names ("Card") say too little to count as the other account.
const MIN_ACCOUNT_NAME = 4;

function pairKey(outId: string, inId: string) {
  return JSON.stringify([outId, inId]);
}
function days(date: string) {
  return Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
  );
}
function dateGap(a: FinancialTransaction, b: FinancialTransaction) {
  return Math.abs(days(a.date) - days(b.date)) / 86_400_000;
}
// Only what a source has settled pairs; a pending side waits until it posts.
function qualifies(t: FinancialTransaction) {
  return (
    t.verification === 'verified' &&
    t.status === 'posted' &&
    BigInt(t.amount.minor) !== 0n
  );
}
function opposite(out: FinancialTransaction, inflow: FinancialTransaction) {
  return (
    BigInt(out.amount.minor) < 0n &&
    BigInt(out.amount.minor) === -BigInt(inflow.amount.minor) &&
    out.amount.code === inflow.amount.code &&
    out.amount.scale === inflow.amount.scale
  );
}
function pairs(
  out: FinancialTransaction,
  inflow: FinancialTransaction,
  windowDays: number,
) {
  return (
    qualifies(out) &&
    qualifies(inflow) &&
    out.accountId !== inflow.accountId &&
    opposite(out, inflow) &&
    dateGap(out, inflow) <= windowDays
  );
}
function names(description: string, accountName: string | undefined) {
  const name = accountName?.trim().toLowerCase();
  return (
    name !== undefined &&
    name.length >= MIN_ACCOUNT_NAME &&
    description.toLowerCase().includes(name)
  );
}
// What one side says about itself: the source calls it a transfer, or its
// description does.
function saysTransfer(t: FinancialTransaction & { transferHint?: boolean }) {
  return t.transferHint === true || DESCRIPTION_SIGNAL.test(t.description);
}
// Enough to link without asking: each side says it is a transfer, or one
// names the other account. One side alone is not enough: a friend's repayment
// marked as a transfer and a card charge of the same amount days later would
// pair, and the charge would leave the spending. A source that says a side is
// not a transfer (`transferHint: false`) rules the pair out of linking.
//
// A wallet's own transfer leg outranks the other side's "not a transfer" when
// that side names the wallet (plans/w2-2-wallets.md, decision 1): a bank files
// a Venmo debit under whatever it likes, but the wallet's receipt says where
// the money went.
function linksAlone(
  out: FinancialTransaction & { transferHint?: boolean },
  inflow: FinancialTransaction & { transferHint?: boolean },
  signals: readonly TransferSignal[],
  namesWallet: boolean,
) {
  if (namesWallet) return true;
  if (out.transferHint === false || inflow.transferHint === false) {
    return false;
  }
  return (
    signals.includes('account-name') ||
    (saysTransfer(out) && saysTransfer(inflow))
  );
}
function signalsOf(
  out: FinancialTransaction & { transferHint?: boolean },
  inflow: FinancialTransaction & { transferHint?: boolean },
  accountNames: ReadonlyMap<string, string>,
): TransferSignal[] {
  const signals: TransferSignal[] = [];
  if (out.transferHint || inflow.transferHint) signals.push('source-category');
  if (
    DESCRIPTION_SIGNAL.test(out.description) ||
    DESCRIPTION_SIGNAL.test(inflow.description)
  ) {
    signals.push('description');
  }
  if (
    names(out.description, accountNames.get(inflow.accountId)) ||
    names(inflow.description, accountNames.get(out.accountId))
  ) {
    signals.push('account-name');
  }
  return signals;
}
function sameEvidence(a: TransferEvidence, b: TransferEvidence) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The matches a profile should have now. A linked match stays while its two
 * transactions still pair, and is dissolved when they no longer do. A
 * rejected pair is never matched again. Everything else is decided afresh:
 * each outflow is paired with an opposite inflow of another account within
 * the window, nearest date first, each transaction in at most one match. A
 * pair is linked only when it is unique (neither side has another candidate)
 * and something besides the amount says it is a transfer (D3); otherwise it
 * is proposed for review.
 */
export function detectTransfers(
  transactions: ReadonlyArray<
    FinancialTransaction & { transferHint?: boolean }
  >,
  accountNames: ReadonlyMap<string, string>,
  matches: readonly TransferMatch[],
  windowDays: number = TRANSFER_WINDOW_DAYS,
  // Rows in a linked refund match: a refund the budget has applied is not
  // proposed as a transfer.
  excluded: ReadonlySet<string> = new Set(),
  // Wallet accounts (Venmo): a pair with one side in a wallet gets the
  // wallet window, and its transfer leg can outrank the other side.
  wallets: ReadonlySet<string> = new Set(),
): TransferDetection {
  const isWalletPair = (
    out: FinancialTransaction,
    inflow: FinancialTransaction,
  ) => wallets.has(out.accountId) !== wallets.has(inflow.accountId);
  const windowOf = (out: FinancialTransaction, inflow: FinancialTransaction) =>
    isWalletPair(out, inflow)
      ? Math.max(windowDays, WALLET_TRANSFER_WINDOW_DAYS)
      : windowDays;
  // The wallet side calls itself a transfer, and the other side's description
  // names the wallet account.
  const namesWallet = (
    out: FinancialTransaction & { transferHint?: boolean },
    inflow: FinancialTransaction & { transferHint?: boolean },
  ) => {
    if (!isWalletPair(out, inflow)) return false;
    const [wallet, other] = wallets.has(out.accountId)
      ? [out, inflow]
      : [inflow, out];
    return (
      wallet.transferHint === true &&
      names(other.description, accountNames.get(wallet.accountId))
    );
  };
  // Wallet rows by external ID: a payment with a funding leg said how it
  // was paid, and a leg's payment is the row its ID extends.
  const walletByExternalId = new Map(
    transactions
      .filter(t => wallets.has(t.accountId))
      .map(t => [`${t.accountId}:${t.externalId}`, t]),
  );
  /**
   * Whether a bank or card outflow funds a wallet row the source could not
   * settle on its own (plans/w2-2-wallets.md, decisions 3 and 4), and how.
   * `out` is the bank or card row; `inflow` the wallet row: a card-funded
   * payment's unverified funding leg, or a payment that did not say how it
   * was paid. The bank or card row must name the wallet.
   */
  function fundingOf(
    out: FinancialTransaction,
    inflow: FinancialTransaction & { transferHint?: boolean },
  ): TransferFunding | null {
    if (
      !qualifies(out) ||
      BigInt(out.amount.minor) >= 0n ||
      wallets.has(out.accountId) ||
      !wallets.has(inflow.accountId) ||
      inflow.verification !== 'unverified' ||
      inflow.status !== 'posted' ||
      out.amount.code !== inflow.amount.code ||
      out.amount.scale !== inflow.amount.scale ||
      dateGap(out, inflow) > WALLET_TRANSFER_WINDOW_DAYS ||
      !names(out.description, accountNames.get(inflow.accountId))
    ) {
      return null;
    }
    const charge = -BigInt(out.amount.minor);
    const leg = BigInt(inflow.amount.minor);
    if (leg > 0n && inflow.transferHint === true) {
      // The payment the leg funds must be in the budget: a receipt without
      // a transaction ID leaves it unverified, and linking would then
      // write the charge and the fee but no payment.
      const payment = inflow.externalId.endsWith(':funding')
        ? walletByExternalId.get(
            `${inflow.accountId}:${inflow.externalId.slice(0, -':funding'.length)}`,
          )
        : undefined;
      if (payment?.verification !== 'verified') return null;
      const fee = charge - leg;
      // 0 < fee <= 3% of the payment, plus a cent.
      if (fee <= 0n || fee * 100n > leg * CARD_FEE_PERCENT + 100n) return null;
      return { kind: 'card', fee: { ...out.amount, minor: fee.toString() } };
    }
    if (
      leg < 0n &&
      inflow.transferHint !== true &&
      -leg === charge &&
      !walletByExternalId.has(
        `${inflow.accountId}:${inflow.externalId}:funding`,
      )
    ) {
      return { kind: 'unstated', fee: { ...out.amount, minor: '0' } };
    }
    return null;
  }
  const byId = new Map(transactions.map(t => [t.id, t]));
  const change: TransferMatchChange[] = [];
  const taken = new Set<string>();
  const rejected = new Set<string>();
  const reusable = new Map<string, TransferMatch>();
  // Rows of a link the user undid: proposed from now on, never linked alone.
  const userUnlinked = new Set<string>();

  for (const match of matches) {
    const out = byId.get(match.outTransactionId);
    const inflow = byId.get(match.inTransactionId);
    if (match.status === 'rejected') {
      rejected.add(pairKey(match.outTransactionId, match.inTransactionId));
      if (match.decidedBy === 'user') {
        userUnlinked.add(match.outTransactionId);
        userUnlinked.add(match.inTransactionId);
      }
    } else if (match.status === 'linked' && match.decidedBy === 'user') {
      // The user confirmed it: kept while the pair still holds.
      const funding =
        out && inflow && match.evidence.funding ? fundingOf(out, inflow) : null;
      if (
        out &&
        inflow &&
        (match.evidence.funding
          ? funding?.kind === match.evidence.funding.kind
          : pairs(out, inflow, windowOf(out, inflow)))
      ) {
        taken.add(out.id);
        taken.add(inflow.id);
        // An amended charge or payment changes the fee: the evidence says
        // the fee the budget is given.
        const evidence = funding
          ? { ...match.evidence, amount: out.amount, funding }
          : match.evidence;
        if (!sameEvidence(match.evidence, evidence)) {
          change.push({
            id: match.id,
            status: 'linked',
            decidedBy: 'user',
            evidence,
          });
        }
      } else {
        change.push({
          id: match.id,
          status: 'dissolved',
          decidedBy: 'source-changed',
          evidence: match.evidence,
        });
      }
    } else {
      // An automatic link is found again like a proposal, so it falls back
      // to proposed when it stops being the only pairing.
      reusable.set(
        pairKey(match.outTransactionId, match.inTransactionId),
        match,
      );
    }
  }

  const free = transactions.filter(
    t => qualifies(t) && !taken.has(t.id) && !excluded.has(t.id),
  );
  const inflows = new Map<string, FinancialTransaction[]>();
  for (const t of free) {
    if (BigInt(t.amount.minor) <= 0n) continue;
    const key = `${t.amount.code}:${t.amount.scale}:${t.amount.minor}`;
    inflows.set(key, [...(inflows.get(key) ?? []), t]);
  }
  const candidates: Array<{
    out: FinancialTransaction & { transferHint?: boolean };
    inflow: FinancialTransaction & { transferHint?: boolean };
    gap: number;
  }> = [];
  const count = new Map<string, number>();
  // A wallet pair 6 or 7 days apart (decision 2) counts only when neither
  // side has a candidate within the usual window and the wide pair is the
  // only one for both: otherwise a weekly series of equal payments would
  // give every row two candidates and nothing would link.
  const wide: typeof candidates = [];
  for (const out of free) {
    if (BigInt(out.amount.minor) >= 0n) continue;
    const key = `${out.amount.code}:${out.amount.scale}:${(-BigInt(out.amount.minor)).toString()}`;
    for (const inflow of inflows.get(key) ?? []) {
      if (!pairs(out, inflow, windowOf(out, inflow))) continue;
      if (rejected.has(pairKey(out.id, inflow.id))) continue;
      const gap = dateGap(out, inflow);
      if (gap > windowDays) {
        wide.push({ out, inflow, gap });
        continue;
      }
      candidates.push({ out, inflow, gap });
      count.set(out.id, (count.get(out.id) ?? 0) + 1);
      count.set(inflow.id, (count.get(inflow.id) ?? 0) + 1);
    }
  }
  // Every 6 or 7 day pair counts against uniqueness, including those whose
  // side has a nearer candidate.
  const wideCount = new Map<string, number>();
  for (const { out, inflow } of wide) {
    wideCount.set(out.id, (wideCount.get(out.id) ?? 0) + 1);
    wideCount.set(inflow.id, (wideCount.get(inflow.id) ?? 0) + 1);
  }
  const nearCount = new Map(count);
  for (const c of wide) {
    const ids = [c.out.id, c.inflow.id];
    // A wide pair already matched stays a candidate, so a nearer row that
    // arrives turns it back into a proposal, as for a near link, rather
    // than taking its place unseen.
    const status = reusable.get(pairKey(c.out.id, c.inflow.id))?.status;
    const held = status === 'linked' || status === 'proposed';
    const lonely = ids.every(
      id => !nearCount.has(id) && wideCount.get(id) === 1,
    );
    if (!held && !lonely) continue;
    candidates.push(c);
    for (const id of ids) {
      count.set(id, (nearCount.get(id) ?? 0) + (wideCount.get(id) ?? 0));
    }
  }
  // An automatic link goes first, so a later row that also fits turns it
  // back into a proposal rather than taking its place. Proposals are ranked
  // afresh: a nearer partner replaces a stale one.
  const known = (c: (typeof candidates)[number]) =>
    reusable.get(pairKey(c.out.id, c.inflow.id))?.status === 'linked' ? 0 : 1;
  candidates.sort(
    (a, b) =>
      known(a) - known(b) ||
      a.gap - b.gap ||
      (a.out.date < b.out.date ? -1 : a.out.date > b.out.date ? 1 : 0) ||
      (a.out.id < b.out.id ? -1 : a.out.id > b.out.id ? 1 : 0) ||
      (a.inflow.id < b.inflow.id ? -1 : a.inflow.id > b.inflow.id ? 1 : 0),
  );

  const create: NewTransferMatch[] = [];
  const kept = new Set<string>();
  const paired = new Set<string>();
  for (const { out, inflow, gap } of candidates) {
    if (paired.has(out.id) || paired.has(inflow.id)) continue;
    paired.add(out.id);
    paired.add(inflow.id);
    const signals = signalsOf(out, inflow, accountNames);
    const unique = count.get(out.id) === 1 && count.get(inflow.id) === 1;
    const evidence: TransferEvidence = {
      amount: out.amount,
      dateGapDays: gap,
      signals,
      unique,
    };
    const status =
      unique &&
      linksAlone(out, inflow, signals, namesWallet(out, inflow)) &&
      !userUnlinked.has(out.id) &&
      !userUnlinked.has(inflow.id)
        ? 'linked'
        : 'proposed';
    const key = pairKey(out.id, inflow.id);
    const existing = reusable.get(key);
    if (!existing) {
      create.push({
        outTransactionId: out.id,
        inTransactionId: inflow.id,
        status,
        evidence,
      });
      continue;
    }
    kept.add(key);
    if (
      existing.status !== status ||
      !sameEvidence(existing.evidence, evidence)
    ) {
      change.push({
        id: existing.id,
        status,
        decidedBy: 'automatic',
        evidence,
      });
    }
  }
  // Funding matches, from what the transfers left: proposed only, nearest
  // first, each row in one match.
  const fundings: Array<{
    out: FinancialTransaction;
    inflow: FinancialTransaction;
    gap: number;
    funding: TransferFunding;
  }> = [];
  const fundingCount = new Map<string, number>();
  const walletRows = transactions.filter(
    t =>
      wallets.has(t.accountId) &&
      t.verification === 'unverified' &&
      !taken.has(t.id) &&
      !excluded.has(t.id) &&
      !paired.has(t.id),
  );
  for (const out of free) {
    if (paired.has(out.id) || wallets.has(out.accountId)) continue;
    for (const inflow of walletRows) {
      if (rejected.has(pairKey(out.id, inflow.id))) continue;
      const funding = fundingOf(out, inflow);
      if (!funding) continue;
      fundings.push({ out, inflow, gap: dateGap(out, inflow), funding });
      fundingCount.set(out.id, (fundingCount.get(out.id) ?? 0) + 1);
      fundingCount.set(inflow.id, (fundingCount.get(inflow.id) ?? 0) + 1);
    }
  }
  fundings.sort(
    (a, b) =>
      a.gap - b.gap ||
      (a.out.id < b.out.id ? -1 : a.out.id > b.out.id ? 1 : 0) ||
      (a.inflow.id < b.inflow.id ? -1 : a.inflow.id > b.inflow.id ? 1 : 0),
  );
  for (const { out, inflow, gap, funding } of fundings) {
    if (paired.has(out.id) || paired.has(inflow.id)) continue;
    paired.add(out.id);
    paired.add(inflow.id);
    const evidence: TransferEvidence = {
      amount: out.amount,
      dateGapDays: gap,
      signals: ['account-name'],
      unique:
        fundingCount.get(out.id) === 1 && fundingCount.get(inflow.id) === 1,
      funding,
    };
    const key = pairKey(out.id, inflow.id);
    const existing = reusable.get(key);
    if (!existing) {
      create.push({
        outTransactionId: out.id,
        inTransactionId: inflow.id,
        status: 'proposed',
        evidence,
      });
      continue;
    }
    kept.add(key);
    if (
      existing.status !== 'proposed' ||
      !sameEvidence(existing.evidence, evidence)
    ) {
      change.push({
        id: existing.id,
        status: 'proposed',
        decidedBy: 'automatic',
        evidence,
      });
    }
  }
  // A proposal no longer found, or a pairing that changed, is dissolved.
  for (const [key, match] of reusable) {
    if (kept.has(key) || match.status === 'dissolved') continue;
    change.push({
      id: match.id,
      status: 'dissolved',
      decidedBy: 'source-changed',
      evidence: match.evidence,
    });
  }
  return { create, change };
}
