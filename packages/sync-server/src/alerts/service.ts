// Alert business rules for one financial profile: raising and resolving
// from source reports, and what each member reads and dismisses.
import { randomUUID } from 'node:crypto';

import type {
  AlertDraft,
  AlertList,
  AlertOccurrence,
  AlertPayloads,
  AlertState,
  AlertType,
  AlertView,
  ApplyResult,
  EventReport,
  SourceReport,
} from './models';
import { EVENT_TYPES } from './models';
import { isAlertType, parseAlertPayload } from './payloads';
import type { AlertRepository, AlertUserRow } from './repository';

/** How long a resolved alert stays in the inbox. */
export const RESOLVED_KEPT_MS = 30 * 86_400_000;
const LIST_LIMIT = 200;
/** Most ids one read or dismiss request may name. */
export const MAX_IDS = 200;

// Printable ASCII: keys are made of identifiers.
const DEDUPE_KEY = /^[\x21-\x7e]{1,300}$/;
const VARIANT = /^[\x21-\x7e]{1,100}$/;

function validate(type: AlertType, drafts: AlertDraft[]) {
  for (const draft of drafts) {
    if (
      draft.type !== type ||
      !DEDUPE_KEY.test(draft.dedupeKey) ||
      !VARIANT.test(draft.variant)
    ) {
      throw new Error('alert-draft-invalid');
    }
    // Refuse a payload this server could not read back.
    parseAlertPayload(type, draft.payload);
  }
}

function iso(ms: number) {
  return new Date(ms).toISOString();
}

/** The member's view of a row, or null when it cannot be read back. */
function toView(row: AlertUserRow): AlertView | null {
  try {
    return readView(row);
  } catch {
    // One bad row must not empty the inbox. Name it, never its payload.
    console.warn(
      `Skipping alert ${row.id} of type ${JSON.stringify(row.type)}: it could not be read`,
    );
    return null;
  }
}

function readView(row: AlertUserRow): AlertView {
  if (!isAlertType(row.type)) throw new Error('alert-type-unknown');
  return {
    id: row.id,
    type: row.type,
    severity: row.severity,
    state: row.state,
    payload: parseAlertPayload(row.type, row.payload),
    openedAt: iso(row.openedAt),
    lastSeenAt: iso(row.lastSeenAt),
    changedAt: iso(row.changedAt),
    resolvedAt: row.resolvedAt === null ? null : iso(row.resolvedAt),
    isRead: row.readAt !== null && row.readAt >= row.changedAt,
    isDismissed: row.dismissedAt !== null && row.dismissedAt >= row.changedAt,
  };
}

export function createAlertService(
  repository: AlertRepository,
  options: {
    /**
     * Whether a type is on now. Read inside the transaction that applies a
     * report, so a report read before the type was turned off changes
     * nothing.
     */
    isEnabled?: (type: AlertType) => boolean;
  } = {},
) {
  function isOff(type: AlertType) {
    return options.isEnabled !== undefined && !options.isEnabled(type);
  }
  return {
    /**
     * Applies one source's complete view of one type, as it was when the
     * source read it (`evaluatedAt`). Idempotent: applying the same report
     * again changes only `lastSeenAt`, so overlapping evaluations never raise
     * twice. A report older than the last one applied for the type changes
     * nothing, so a slow evaluation cannot undo a newer one. `now` is the
     * time it is applied: a stored time later than that came from a clock
     * that has since jumped back, and is ignored, so it cannot freeze
     * evaluation until the clock catches up. `reader` is the person the report
     * came from, if any: a new alert they know of already is read for them.
     */
    apply(
      report: SourceReport,
      evaluatedAt: number,
      now: number = evaluatedAt,
      reader?: string,
    ): ApplyResult {
      const type: AlertType = report.type;
      if (EVENT_TYPES.includes(type)) throw new Error('alert-report-kind');
      const ended = report.ended ?? [];
      validate(type, report.raised);
      validate(type, ended);
      return repository.transaction(() => {
        const removed: string[] = [];
        const surfaced: string[] = [];
        const resolved: string[] = [];
        if (isStale(type, evaluatedAt, now) || isOff(type)) {
          return { removed, surfaced, resolved };
        }
        repository.setEvaluatedAt(type, evaluatedAt);
        for (const subject of report.marked ?? []) {
          repository.setMark(type, subject, evaluatedAt);
        }
        const keep = new Set([
          ...report.raised.map(draft => draft.dedupeKey),
          ...report.unknown,
        ]);
        const subjects = new Set([
          ...report.subjects,
          ...keep,
          ...ended.map(draft => draft.dedupeKey),
        ]);
        for (const alert of repository.keys(type)) {
          if (subjects.has(alert.dedupeKey)) continue;
          repository.remove(alert.id);
          removed.push(alert.id);
        }
        for (const draft of report.raised) {
          const existing = repository.find(type, draft.dedupeKey);
          if (!existing) {
            const id = randomUUID();
            repository.insert({
              id,
              type,
              dedupeKey: draft.dedupeKey,
              severity: draft.severity,
              state: 'open',
              variant: draft.variant,
              payload: draft.payload,
              openedAt: evaluatedAt,
              lastSeenAt: evaluatedAt,
              changedAt: evaluatedAt,
              resolvedAt: null,
            });
            if (!draft.isTold) surfaced.push(id);
            else if (reader) repository.mark(reader, id, 'read_at', now);
            continue;
          }
          const reopened = existing.state === 'resolved';
          const changed =
            !draft.isTold && (reopened || existing.variant !== draft.variant);
          repository.update({
            ...existing,
            severity: draft.severity,
            state: 'open',
            variant: draft.variant,
            payload: draft.payload,
            openedAt: reopened ? evaluatedAt : existing.openedAt,
            lastSeenAt: evaluatedAt,
            changedAt: changed ? evaluatedAt : existing.changedAt,
            resolvedAt: null,
          });
          if (changed) surfaced.push(existing.id);
        }
        // Why it ended goes into the payload before it resolves.
        for (const draft of ended) {
          if (keep.has(draft.dedupeKey)) continue;
          const existing = repository.find(type, draft.dedupeKey);
          if (existing?.state !== 'open') continue;
          repository.update({ ...existing, payload: draft.payload });
        }
        for (const open of repository.openKeys(type)) {
          if (keep.has(open.dedupeKey)) continue;
          repository.resolve(open.id, evaluatedAt);
          resolved.push(open.id);
        }
        return { removed, surfaced, resolved };
      });
    },

    /**
     * Applies one source's view of one event type (see `EventReport`).
     * Idempotent, and an older report than the last applied changes
     * nothing, as for `apply`. An event is raised once: a key that exists,
     * open or resolved, never surfaces again.
     */
    applyEvents(
      report: EventReport,
      evaluatedAt: number,
      now: number = evaluatedAt,
    ): ApplyResult {
      const type: AlertType = report.type;
      if (report.kind !== 'event' || !EVENT_TYPES.includes(type)) {
        throw new Error('alert-report-kind');
      }
      validate(type, report.current);
      for (const subject of [...report.marked, ...report.unmarked]) {
        if (!DEDUPE_KEY.test(subject)) throw new Error('alert-draft-invalid');
      }
      return repository.transaction(() => {
        const removed: string[] = [];
        const surfaced: string[] = [];
        const resolved: string[] = [];
        if (isStale(type, evaluatedAt, now) || isOff(type)) {
          return { removed, surfaced, resolved };
        }
        repository.setEvaluatedAt(type, evaluatedAt);
        for (const subject of report.marked) {
          repository.setMark(type, subject, evaluatedAt);
        }
        for (const subject of report.unmarked) {
          repository.removeMark(type, subject);
        }
        for (const key of report.gone) {
          const existing = repository.find(type, key);
          if (!existing) continue;
          repository.remove(existing.id);
          removed.push(existing.id);
        }
        for (const draft of report.current) {
          const existing = repository.find(type, draft.dedupeKey);
          if (!existing) {
            const id = randomUUID();
            repository.insert({
              id,
              type,
              dedupeKey: draft.dedupeKey,
              severity: draft.severity,
              state: 'open',
              variant: draft.variant,
              payload: draft.payload,
              openedAt: evaluatedAt,
              lastSeenAt: evaluatedAt,
              changedAt: evaluatedAt,
              resolvedAt: null,
            });
            surfaced.push(id);
            continue;
          }
          // Resolved stays resolved; open takes what it says now (pending
          // then posted) without counting as new.
          if (existing.state !== 'open') continue;
          repository.update({
            ...existing,
            severity: draft.severity,
            variant: draft.variant,
            payload: draft.payload,
            lastSeenAt: evaluatedAt,
          });
        }
        for (const key of report.ended) {
          const existing = repository.find(type, key);
          if (!existing || existing.state !== 'open') continue;
          repository.resolve(existing.id, evaluatedAt);
          resolved.push(existing.id);
        }
        return { removed, surfaced, resolved };
      });
    },

    /** Keys of this type's open alerts, for an event source to recheck. */
    openKeys(type: AlertType): string[] {
      return repository.openKeys(type).map(row => row.dedupeKey);
    },

    /**
     * Payloads of this type's alerts that are open or opened since
     * `openedSince`: what event sources need to recognize their own alerts.
     * One that cannot be read is left out.
     */
    eventsSince<T extends AlertType>(
      type: T,
      openedSince: number,
    ): { key: string; state: AlertState; payload: AlertPayloads[T] }[] {
      return repository.openOrSince(type, openedSince).flatMap(row => {
        try {
          return [
            {
              key: row.dedupeKey,
              state: row.state,
              payload: parseAlertPayload(type, row.payload),
            },
          ];
        } catch {
          return [];
        }
      });
    },

    /** A dedupe key for `key` that does not show what it stands for. */
    keyFor(type: AlertType, key: string): string {
      return repository.keyFor(type, key);
    },

    /**
     * Resolves every open alert of a type (it was turned off). It also
     * counts as an evaluation at `now`, so a report read before it changes
     * nothing: a running evaluation cannot reopen what this resolved.
     */
    resolveType(type: AlertType, now: number) {
      repository.transaction(() => {
        if (type === 'balance.low') {
          for (const open of repository.openKeys(type)) {
            const row = repository.find(type, open.dedupeKey);
            if (!row) continue;
            const payload = parseAlertPayload('balance.low', row.payload);
            repository.update({
              ...row,
              payload: { ...payload, ended: 'turned-off' },
            });
          }
        }
        if (type === 'budget.limit') {
          for (const open of repository.openKeys(type)) {
            const row = repository.find(type, open.dedupeKey);
            if (!row) continue;
            const payload = parseAlertPayload('budget.limit', row.payload);
            repository.update({
              ...row,
              payload: { ...payload, ended: 'turned-off' },
            });
          }
          // Back on starts over, quietly: what was crossed meanwhile is not
          // told all at once.
          for (const subject of repository.marks(type).keys()) {
            repository.removeMark(type, subject);
          }
        }
        repository.resolveAll(type, now);
        repository.setEvaluatedAt(type, now);
      });
    },

    /** Surfaced alerts with the change that surfaced them, for delivery. */
    occurrences(ids: string[]): AlertOccurrence[] {
      const unique = [...new Set(ids)];
      const changed = new Map(
        repository.changedAt(unique).map(row => [row.id, row]),
      );
      // In the order they surfaced, which is the order they are pushed.
      return unique.flatMap(id => {
        const row = changed.get(id);
        return row ? [row] : [];
      });
    },

    /** When this type was last evaluated, if ever. */
    lastEvaluatedAt(type: AlertType): number | null {
      return repository.evaluatedAt(type);
    },

    /** When an event source first saw each subject ready. */
    marks(type: AlertType): Map<string, number> {
      return repository.marks(type);
    },

    /** Open alerts, and those resolved in the last 30 days. */
    list(userId: string, now: number): AlertList {
      const alerts = repository
        .listFor(userId, now - RESOLVED_KEPT_MS, LIST_LIMIT)
        .map(toView)
        .filter(alert => alert !== null)
        // A stopped phone is its owner's to fix: no one else is told.
        .filter(
          alert =>
            !(
              alert.type === 'channel.push_stopped' &&
              'userId' in alert.payload &&
              alert.payload.userId !== userId
            ),
        );
      return {
        alerts,
        unread: alerts.filter(
          alert =>
            alert.state === 'open' && !alert.isRead && !alert.isDismissed,
        ).length,
      };
    },

    /** Marks this profile's alerts among `ids` read by the person. */
    markRead(userId: string, ids: string[], now: number) {
      return mark(userId, ids, 'read_at', now);
    },

    /**
     * Hides alerts from the person until they change: a reopened alert, or
     * one that says something new, shows again.
     */
    dismiss(userId: string, ids: string[], now: number) {
      return mark(userId, ids, 'dismissed_at', now);
    },
  };

  // A report older than the last one applied for the type. A stored time
  // later than `now` came from a clock that jumped back, and is ignored.
  function isStale(type: AlertType, evaluatedAt: number, now: number) {
    const stored = repository.evaluatedAt(type);
    const last = stored !== null && stored <= now ? stored : null;
    return last !== null && evaluatedAt < last;
  }

  function mark(
    userId: string,
    ids: string[],
    field: 'read_at' | 'dismissed_at',
    now: number,
  ) {
    return repository.transaction(() => {
      const found = repository.existing([...new Set(ids)]);
      for (const id of found) repository.mark(userId, id, field, now);
      return found.length;
    });
  }
}

export type AlertService = ReturnType<typeof createAlertService>;
