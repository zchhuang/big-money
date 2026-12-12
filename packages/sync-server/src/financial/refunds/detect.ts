import type { Counterparty, FinancialTransaction } from '#financial/models';

import {
  MAX_SHARES,
  REFUND_WINDOW_DAYS,
  REIMBURSEMENT_WINDOW_DAYS,
} from './models';
import type {
  RefundEvidence,
  RefundKind,
  RefundMatch,
  RefundSignal,
  RefundStatus,
} from './models';

// Finds refunds and repayments of a profile's purchases. Pure: the service
// reads the transactions and matches, and writes what this returns.

export type NewRefundMatch = {
  kind: RefundKind;
  purchaseTransactionId: string;
  inflowTransactionId: string;
  status: Extract<RefundStatus, 'proposed' | 'linked'>;
  evidence: RefundEvidence;
};
export type RefundMatchChange = {
  id: string;
  status: RefundStatus;
  decidedBy: RefundMatch['decidedBy'];
  evidence: RefundEvidence;
};
export type RefundDetection = {
  create: NewRefundMatch[];
  change: RefundMatchChange[];
};

type Row = FinancialTransaction;

function pairKey(purchaseId: string, inflowId: string) {
  return JSON.stringify([purchaseId, inflowId]);
}
function days(date: string) {
  return Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
  );
}
function dateGap(purchase: Row, inflow: Row) {
  return (days(inflow.date) - days(purchase.date)) / 86_400_000;
}
function minor(t: Row) {
  return BigInt(t.amount.minor);
}
// Only what a source has settled is matched; a pending row waits.
function qualifies(t: Row) {
  return (
    t.verification === 'verified' && t.status === 'posted' && minor(t) !== 0n
  );
}
function partyName(party: Counterparty) {
  return party.name.trim().toLowerCase().replace(/\s+/g, ' ');
}
/** The same counterparty: by the source's ID when both have one, else name. */
export function sameParty(a: Counterparty, b: Counterparty) {
  return a.entityId && b.entityId
    ? a.entityId === b.entityId
    : partyName(a) === partyName(b);
}
/**
 * Which share of the purchase the inflow is: 1 for all of it, 2–6 for that
 * even share rounded either way to the cent, 0 for another part, or null
 * when it is more than the purchase.
 */
export function shareOf(inflowMinor: bigint, purchaseMinor: bigint) {
  const total = -purchaseMinor;
  if (inflowMinor <= 0n || inflowMinor > total) return null;
  if (inflowMinor === total) return 1;
  for (let n = 2; n <= MAX_SHARES; n++) {
    const big = BigInt(n);
    const floor = total / big;
    const ceil = floor + (total % big === 0n ? 0n : 1n);
    if (inflowMinor === floor || inflowMinor === ceil) return n;
  }
  return 0;
}
// Whether an inflow and an earlier purchase could be one refund or repayment.
function candidateKind(
  purchase: Row,
  inflow: Row,
): { kind: RefundKind; share: number } | null {
  if (
    purchase.amount.code !== inflow.amount.code ||
    purchase.amount.scale !== inflow.amount.scale
  ) {
    return null;
  }
  const gap = dateGap(purchase, inflow);
  if (gap < 0) return null;
  const share = shareOf(minor(inflow), minor(purchase));
  if (share === null) return null;
  const from = inflow.counterparty;
  const to = purchase.counterparty;
  if (!from) return null;
  if (to && sameParty(from, to)) {
    return gap <= REFUND_WINDOW_DAYS ? { kind: 'refund', share } : null;
  }
  // A person paying back the purchase or an even share of it (decision 4).
  if (
    from.kind === 'person' &&
    share >= 1 &&
    gap <= REIMBURSEMENT_WINDOW_DAYS
  ) {
    return { kind: 'reimbursement', share };
  }
  return null;
}
function signalsOf(purchase: Row, inflow: Row, kind: RefundKind) {
  const signals: RefundSignal[] = [];
  if (kind === 'refund' && inflow.counterparty) {
    signals.push('same-counterparty');
  }
  if (inflow.refundHint) signals.push('refund-word');
  if (purchase.accountId === inflow.accountId) signals.push('same-account');
  return signals;
}
function sameEvidence(a: RefundEvidence, b: RefundEvidence) {
  return JSON.stringify(a) === JSON.stringify(b);
}
/** Whether a pair the user chose still holds: both settled, same money. */
function stillPairs(purchase: Row | undefined, inflow: Row | undefined) {
  return (
    !!purchase &&
    !!inflow &&
    qualifies(purchase) &&
    qualifies(inflow) &&
    purchase.amount.code === inflow.amount.code &&
    purchase.amount.scale === inflow.amount.scale &&
    shareOf(minor(inflow), minor(purchase)) !== null
  );
}

/**
 * The refund matches a profile should have now.
 *
 * - A match the user linked stays while its rows still pair.
 * - A rejected pair is never matched again.
 * - Everything else is decided afresh. Each inflow is paired with at most
 *   one earlier purchase; a purchase may be paid back by several inflows,
 *   up to its amount.
 * - A refund with no counterparty is proposed only when it is the whole of
 *   the one same-account purchase of its amount in the window.
 * - A refund is linked without asking only when all of these hold
 *   (decision 2): same counterparty, same account, the whole amount, unique
 *   (neither row had another candidate), the source calls it a refund, and
 *   the user has not undone a match of this inflow. Everything else is
 *   proposed.
 *
 * `excluded` are rows in a live transfer match: a transfer wins (decision 7).
 */
export function detectRefunds(
  transactions: readonly Row[],
  matches: readonly RefundMatch[],
  excluded: ReadonlySet<string> = new Set(),
): RefundDetection {
  const byId = new Map(transactions.map(t => [t.id, t]));
  const change: RefundMatchChange[] = [];
  const takenInflows = new Set<string>();
  // What is left of each purchase after the user's own matches.
  const repaid = new Map<string, bigint>();
  const rejected = new Set<string>();
  const reusable = new Map<string, RefundMatch>();
  const userUndone = new Set<string>();

  // The user's links that still pair, by purchase.
  type UserLink = { match: RefundMatch; purchase: Row; inflow: Row };
  const userLinks = new Map<string, UserLink[]>();
  for (const match of matches) {
    const purchase = byId.get(match.purchaseTransactionId);
    const inflow = byId.get(match.inflowTransactionId);
    if (match.status === 'rejected') {
      rejected.add(
        pairKey(match.purchaseTransactionId, match.inflowTransactionId),
      );
      if (match.decidedBy === 'user') userUndone.add(match.inflowTransactionId);
    } else if (match.status === 'linked' && match.decidedBy === 'user') {
      if (
        stillPairs(purchase, inflow) &&
        purchase &&
        inflow &&
        !excluded.has(purchase.id) &&
        !excluded.has(inflow.id)
      ) {
        const links = userLinks.get(purchase.id) ?? [];
        links.push({ match, purchase, inflow });
        userLinks.set(purchase.id, links);
      } else {
        change.push({
          id: match.id,
          status: 'dissolved',
          decidedBy: 'source-changed',
          evidence: match.evidence,
        });
      }
    } else {
      reusable.set(
        pairKey(match.purchaseTransactionId, match.inflowTransactionId),
        match,
      );
    }
  }

  // A purchase revised down may no longer cover the user's links: the newest
  // (latest inflow) go back to detection until the rest fit, which proposes
  // again those that still can.
  for (const [purchaseId, links] of userLinks) {
    links.sort(
      (a, b) =>
        dateGap(b.inflow, a.inflow) ||
        (a.match.id < b.match.id ? -1 : a.match.id > b.match.id ? 1 : 0),
    );
    let total = links.reduce((sum, l) => sum + minor(l.inflow), 0n);
    for (let newest = links.pop(); newest; newest = links.pop()) {
      if (total <= -minor(newest.purchase)) {
        links.push(newest);
        break;
      }
      total -= minor(newest.inflow);
      reusable.set(pairKey(purchaseId, newest.inflow.id), newest.match);
    }
    for (const link of links) takenInflows.add(link.inflow.id);
    repaid.set(purchaseId, total);
  }

  const usable = transactions.filter(t => qualifies(t) && !excluded.has(t.id));
  // Purchases by counterparty, and by amount, so each inflow looks only at
  // the purchases it could pay back.
  const byParty = new Map<string, Row[]>();
  const byAmount = new Map<string, Row[]>();
  function add(map: Map<string, Row[]>, key: string, t: Row) {
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  }
  for (const t of usable) {
    if (minor(t) >= 0n || t.transferHint === true) continue;
    if (t.counterparty) {
      if (t.counterparty.entityId) {
        add(byParty, `e:${t.counterparty.entityId}`, t);
      }
      add(byParty, `n:${partyName(t.counterparty)}`, t);
    }
    add(byAmount, `${t.amount.code}:${t.amount.scale}:${-minor(t)}`, t);
  }
  type Candidate = {
    purchase: Row;
    inflow: Row;
    kind: RefundKind;
    share: number;
    gap: number;
  };
  const all: Candidate[] = [];
  for (const inflow of usable) {
    if (minor(inflow) <= 0n || takenInflows.has(inflow.id)) continue;
    const party = inflow.counterparty;
    if (!party) {
      // A refund the source names no one for: proposed, never linked, when it
      // has exactly one same-account purchase of its exact amount in the
      // refund window. Anything else waits for "Pays back…".
      if (!inflow.refundHint) continue;
      const same = (
        byAmount.get(
          `${inflow.amount.code}:${inflow.amount.scale}:${minor(inflow)}`,
        ) ?? []
      ).filter(t => {
        const gap = dateGap(t, inflow);
        return (
          t.accountId === inflow.accountId &&
          gap >= 0 &&
          gap <= REFUND_WINDOW_DAYS
        );
      });
      if (same.length !== 1) continue;
      const [purchase] = same;
      if (rejected.has(pairKey(purchase.id, inflow.id))) continue;
      all.push({
        purchase,
        inflow,
        kind: 'refund',
        share: 1,
        gap: dateGap(purchase, inflow),
      });
      continue;
    }
    const seen = new Set<string>();
    const pool: Row[] = [];
    function look(list: Row[] | undefined) {
      for (const t of list ?? []) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          pool.push(t);
        }
      }
    }
    if (party.entityId) look(byParty.get(`e:${party.entityId}`));
    look(byParty.get(`n:${partyName(party)}`));
    if (party.kind === 'person') {
      const amount = minor(inflow);
      for (let n = 1n; n <= BigInt(MAX_SHARES); n++) {
        for (
          let total = amount * n - (n - 1n);
          total <= amount * n + (n - 1n);
          total++
        ) {
          look(
            byAmount.get(
              `${inflow.amount.code}:${inflow.amount.scale}:${total}`,
            ),
          );
        }
      }
    }
    for (const purchase of pool) {
      if (rejected.has(pairKey(purchase.id, inflow.id))) continue;
      const found = candidateKind(purchase, inflow);
      if (!found) continue;
      all.push({
        purchase,
        inflow,
        ...found,
        gap: dateGap(purchase, inflow),
      });
    }
  }
  // An automatic link goes first, then refunds, whole amounts, the nearest
  // date, and IDs, so the result does not depend on the order rows were read.
  const known = (c: Candidate) =>
    reusable.get(pairKey(c.purchase.id, c.inflow.id))?.status === 'linked'
      ? 0
      : 1;
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  all.sort(
    (a, b) =>
      known(a) - known(b) ||
      (a.kind === b.kind ? 0 : a.kind === 'refund' ? -1 : 1) ||
      (a.share === 1 ? 0 : 1) - (b.share === 1 ? 0 : 1) ||
      a.gap - b.gap ||
      cmp(a.purchase.id, b.purchase.id) ||
      cmp(a.inflow.id, b.inflow.id),
  );
  // An automatic link still a candidate stays (like a transfer's): it holds
  // its share of the purchase first. Another inflow is a candidate for the
  // purchase only if it fits what is left after the links, so a purchase
  // refunded in full takes no new candidates and its link stays unique.
  const held = new Map(repaid);
  const sticky = new Set<Candidate>();
  const stickyInflows = new Set<string>();
  for (const c of all) {
    if (known(c) !== 0 || stickyInflows.has(c.inflow.id)) continue;
    const total = (held.get(c.purchase.id) ?? 0n) + minor(c.inflow);
    if (total > -minor(c.purchase)) continue;
    held.set(c.purchase.id, total);
    sticky.add(c);
    stickyInflows.add(c.inflow.id);
  }
  const candidates = all.filter(
    c =>
      sticky.has(c) ||
      (!stickyInflows.has(c.inflow.id) &&
        minor(c.inflow) <=
          -minor(c.purchase) - (held.get(c.purchase.id) ?? 0n)),
  );
  const count = new Map<string, number>();
  for (const { purchase, inflow } of candidates) {
    count.set(purchase.id, (count.get(purchase.id) ?? 0) + 1);
    count.set(inflow.id, (count.get(inflow.id) ?? 0) + 1);
  }

  const create: NewRefundMatch[] = [];
  const kept = new Set<string>();
  const paired = new Set<string>();
  for (const { purchase, inflow, kind, share, gap } of candidates) {
    if (paired.has(inflow.id)) continue;
    const left = -minor(purchase) - (repaid.get(purchase.id) ?? 0n);
    if (minor(inflow) > left) continue;
    paired.add(inflow.id);
    repaid.set(purchase.id, (repaid.get(purchase.id) ?? 0n) + minor(inflow));
    const signals = signalsOf(purchase, inflow, kind);
    const unique = count.get(purchase.id) === 1 && count.get(inflow.id) === 1;
    const evidence: RefundEvidence = {
      amount: inflow.amount,
      purchaseAmount: purchase.amount,
      share,
      dateGapDays: gap,
      signals,
      unique,
    };
    const status =
      kind === 'refund' &&
      share === 1 &&
      signals.includes('same-counterparty') &&
      unique &&
      signals.includes('refund-word') &&
      signals.includes('same-account') &&
      !userUndone.has(inflow.id)
        ? 'linked'
        : 'proposed';
    const key = pairKey(purchase.id, inflow.id);
    const existing = reusable.get(key);
    if (!existing) {
      create.push({
        kind,
        purchaseTransactionId: purchase.id,
        inflowTransactionId: inflow.id,
        status,
        evidence,
      });
      continue;
    }
    kept.add(key);
    // A user's link taken back (its purchase revised down) says why.
    const decidedBy =
      existing.decidedBy === 'user'
        ? status === 'linked'
          ? 'automatic'
          : 'source-changed'
        : existing.status === status
          ? existing.decidedBy
          : 'automatic';
    if (
      existing.status !== status ||
      existing.decidedBy !== decidedBy ||
      !sameEvidence(existing.evidence, evidence)
    ) {
      change.push({ id: existing.id, status, decidedBy, evidence });
    }
  }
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
