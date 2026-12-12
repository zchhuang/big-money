// Alert business rules for one financial profile: raising and resolving
// from source reports, and what each member reads and dismisses.
import { randomUUID } from 'node:crypto';

import type {
  AlertList,
  AlertType,
  AlertView,
  ApplyResult,
  SourceReport,
} from './models';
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

export function createAlertService(repository: AlertRepository) {
  return {
    /**
     * Applies one source's complete view of one type, as it was when the
     * source read it (`evaluatedAt`). Idempotent: applying the same report
     * again changes only `lastSeenAt`, so overlapping evaluations never raise
     * twice. A report older than the last one applied for the type changes
     * nothing, so a slow evaluation cannot undo a newer one. `now` is the
     * time it is applied: a stored time later than that came from a clock
     * that has since jumped back, and is ignored, so it cannot freeze
     * evaluation until the clock catches up.
     */
    apply(
      report: SourceReport,
      evaluatedAt: number,
      now: number = evaluatedAt,
    ): ApplyResult {
      const type: AlertType = report.type;
      for (const draft of report.raised) {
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
      return repository.transaction(() => {
        const removed: string[] = [];
        const surfaced: string[] = [];
        const resolved: string[] = [];
        const stored = repository.evaluatedAt(type);
        const last = stored !== null && stored <= now ? stored : null;
        if (last !== null && evaluatedAt < last) {
          return { removed, surfaced, resolved };
        }
        repository.setEvaluatedAt(type, evaluatedAt);
        const keep = new Set([
          ...report.raised.map(draft => draft.dedupeKey),
          ...report.unknown,
        ]);
        const subjects = new Set([...report.subjects, ...keep]);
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
            surfaced.push(id);
            continue;
          }
          const reopened = existing.state === 'resolved';
          const changed = reopened || existing.variant !== draft.variant;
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
        for (const open of repository.openKeys(type)) {
          if (keep.has(open.dedupeKey)) continue;
          repository.resolve(open.id, evaluatedAt);
          resolved.push(open.id);
        }
        return { removed, surfaced, resolved };
      });
    },

    /** Open alerts, and those resolved in the last 30 days. */
    list(userId: string, now: number): AlertList {
      const alerts = repository
        .listFor(userId, now - RESOLVED_KEPT_MS, LIST_LIMIT)
        .map(toView)
        .filter(alert => alert !== null);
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
