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

function toView(row: AlertUserRow): AlertView {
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
     * Applies one source's complete view of one type. Idempotent: applying
     * the same report again changes only `lastSeenAt`, so overlapping
     * evaluations never raise twice.
     */
    apply(report: SourceReport, now: number): ApplyResult {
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
        const surfaced: string[] = [];
        const resolved: string[] = [];
        const keep = new Set([
          ...report.raised.map(draft => draft.dedupeKey),
          ...report.unknown,
        ]);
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
              openedAt: now,
              lastSeenAt: now,
              changedAt: now,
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
            openedAt: reopened ? now : existing.openedAt,
            lastSeenAt: now,
            changedAt: changed ? now : existing.changedAt,
            resolvedAt: null,
          });
          if (changed) surfaced.push(existing.id);
        }
        for (const open of repository.openKeys(type)) {
          if (keep.has(open.dedupeKey)) continue;
          repository.resolve(open.id, now);
          resolved.push(open.id);
        }
        return { surfaced, resolved };
      });
    },

    /** Open alerts, and those resolved in the last 30 days. */
    list(userId: string, now: number): AlertList {
      const alerts = repository
        .listFor(userId, now - RESOLVED_KEPT_MS, LIST_LIMIT)
        .map(toView);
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
