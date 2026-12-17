// Phone delivery (W10 M3, docs/big-money/ALERTS.md): each person's Bark
// channels, the push of every alert that surfaces to each member's working
// channels, and the rules that keep a phone quiet: quiet hours, nothing
// stale, several at once as one push, and at most so many an hour.
import { randomUUID } from 'node:crypto';

import type {
  AlertOccurrence,
  AlertSeverity,
  AlertView,
  PersonAlertSettings,
} from '#alerts/models';
import type { AlertService } from '#alerts/service';

import {
  BARK_IV_LENGTH,
  BARK_KEY_LENGTH,
  HOSTED_BARK,
  parseBarkTarget,
  randomBarkText,
  sendBark,
} from './bark';
import type { BarkMessage, BarkOutcome, BarkTransport } from './bark';
import {
  alertMessage,
  budgetsMessage,
  daysLeftIn,
  summaryMessage,
  testMessage,
} from './messages';
import { localDay, sendableAt } from './quiet-hours';
import type {
  ChannelRow,
  DeliveryRepository,
  DeliveryRow,
  DeliveryState,
} from './repository';

/** More than this many due at once go as one "N new alerts" push. */
export const COLLAPSE_OVER = 3;
/** Pushes a channel may send in an hour; the rest wait and go as one. */
export const PUSHES_PER_HOUR = 10;
/** A push this late is dropped, so nothing floods in after an outage. */
export const STALE_AFTER_MS = 24 * 3_600_000;
const HOUR_MS = 3_600_000;
/**
 * Budget alerts wait for the next whole minute that is at least this far off.
 * What a bank refresh brings is categorized over some seconds, and goes as one
 * push; and an amount corrected at once sends nothing.
 */
const BUDGET_WAIT_MS = 30_000;
const MINUTE_MS = 60_000;
/** A claim older than this was a run that died (the job times out at 60s). */
const CLAIM_STALE_MS = 5 * 60_000;
const TESTS_KEPT = 5;
const LABEL_MAX = 60;

export const DELIVERY_REFUSALS = [
  'invalid-bark-target',
  'bark-server-owner-only',
  'invalid-channel-label',
  'invalid-app-url',
  'channel-not-found',
] as const;

export function isDeliveryRefusal(error: unknown): error is Error {
  return (
    error instanceof Error &&
    DELIVERY_REFUSALS.some(reason => reason === error.message)
  );
}

function fail(reason: (typeof DELIVERY_REFUSALS)[number]): never {
  throw new Error(reason);
}

/** What the person sees of a channel: never its keys. */
export type ChannelView = {
  id: string;
  kind: 'bark';
  label: string;
  state: ChannelRow['state'];
  createdAt: string;
  lastSuccessAt: string | null;
  lastDelivery: {
    kind: 'alert' | 'test';
    state: DeliveryState;
    at: string;
    errorCode: string | null;
  } | null;
};

/** Shown once, to be typed into Bark: Settings → Encryption. */
export type ChannelSecret = {
  algorithm: 'AES256';
  mode: 'GCM';
  key: string;
  /** Bark asks for one; each push sends its own, so any 12 characters do. */
  iv: string;
};

export type TestResult = {
  status: BarkOutcome['kind'];
  code: string | null;
};

export type DeliveryDeps = {
  repository: DeliveryRepository;
  /** This profile's alerts, as one person sees them. */
  alerts: Pick<AlertService, 'list'>;
  person: (userId: string) => PersonAlertSettings;
  transport: BarkTransport;
  /** Queues the delivery job for a channel at `runAt`. */
  enqueue: (channelId: string, runAt: number) => void;
  /** A phone stopped: evaluate, so its alert is raised. */
  onChannelGone: () => void;
  now?: () => number;
};

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  info: 0,
  warning: 1,
  action: 2,
};

function iso(ms: number) {
  return new Date(ms).toISOString();
}

/** An origin the browser was on: where a tap opens Big Money again. */
function readAppUrl(raw: unknown): string {
  if (typeof raw !== 'string') fail('invalid-app-url');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    fail('invalid-app-url');
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username ||
    url.password
  ) {
    fail('invalid-app-url');
  }
  return url.origin;
}

function readLabel(raw: unknown): string {
  if (raw === undefined) return 'iPhone';
  if (typeof raw !== 'string') fail('invalid-channel-label');
  const label = raw.trim();
  const hasControl = [...label].some(char => char.charCodeAt(0) < 0x20);
  if (!label || label.length > LABEL_MAX || hasControl) {
    fail('invalid-channel-label');
  }
  return label;
}

function secret(key: string): ChannelSecret {
  return {
    algorithm: 'AES256',
    mode: 'GCM',
    key,
    iv: randomBarkText(BARK_IV_LENGTH),
  };
}

/** A budget's month that ended while its push waited is nobody's news. */
function isMonthOver({ payload }: AlertView, today: string) {
  return 'budgetId' in payload && daysLeftIn(payload.month, today) < 0;
}

export function createDeliveryService(deps: DeliveryDeps) {
  const { repository } = deps;
  const now = deps.now ?? Date.now;

  function view(channel: ChannelRow): ChannelView {
    const last = repository.lastDelivery(channel.id);
    return {
      id: channel.id,
      kind: channel.kind,
      label: channel.label,
      state: channel.state,
      createdAt: iso(channel.createdAt),
      lastSuccessAt:
        channel.lastSuccessAt === null ? null : iso(channel.lastSuccessAt),
      lastDelivery: last && {
        kind: last.kind,
        state: last.state,
        at: iso(last.sentAt ?? last.createdAt),
        errorCode: last.errorCode,
      },
    };
  }

  function own(userId: string, id: string): ChannelRow {
    const channel = repository.channel(userId, id);
    if (!channel) fail('channel-not-found');
    return channel;
  }

  /** Another Bark server than the hosted one is the server owner's alone. */
  function mayUse(userId: string, server: string) {
    return server === HOSTED_BARK || repository.isServerOwner(userId);
  }

  /** A phone that Bark no longer knows: stop, and say so in the inbox. */
  function stop(
    channel: ChannelRow,
    claimed: { ids: string[]; claimId: string },
    at: number,
    code: string,
  ) {
    repository.transaction(() => {
      repository.setState(channel.id, 'gone', at);
      const outcome = { state: 'gone', errorCode: code } as const;
      repository.finish(claimed.ids, claimed.claimId, outcome);
      repository.closeQueue(channel.id, outcome, at - CLAIM_STALE_MS);
    });
    deps.onChannelGone();
  }

  function scheduleNext(channelId: string) {
    const next = repository.nextDue(channelId, CLAIM_STALE_MS);
    if (next !== null) deps.enqueue(channelId, next);
  }

  return {
    list(userId: string): ChannelView[] {
      return repository.channelsOf(userId).map(view);
    },

    /**
     * Adds a phone from Bark's push URL. It starts `pending`: nothing is
     * sent to it until a test push gets through with the key shown here.
     */
    create(
      userId: string,
      raw: { target?: unknown; label?: unknown; appUrl?: unknown },
    ): { channel: ChannelView; secret: ChannelSecret } {
      const target =
        typeof raw.target === 'string' ? parseBarkTarget(raw.target) : null;
      if (!target) fail('invalid-bark-target');
      if (!mayUse(userId, target.server)) fail('bark-server-owner-only');
      const label = readLabel(raw.label);
      const appUrl = readAppUrl(raw.appUrl);
      const key = randomBarkText(BARK_KEY_LENGTH);
      const id = randomUUID();
      const at = now();
      repository.insertChannel(
        { id, userId, label },
        { server: target.server, deviceKey: target.deviceKey, key, appUrl },
        at,
      );
      return { channel: view(own(userId, id)), secret: secret(key) };
    },

    /** A new key; the old one stops working, and a test push is needed again. */
    regenerateKey(userId: string, id: string): ChannelSecret {
      const channel = own(userId, id);
      const key = randomBarkText(BARK_KEY_LENGTH);
      const at = now();
      repository.transaction(() => {
        repository.saveConfig(
          channel,
          { ...repository.config(channel), key },
          at,
        );
        repository.setState(channel.id, 'pending', at);
      });
      return secret(key);
    },

    remove(userId: string, id: string) {
      if (!repository.removeChannel(userId, id)) fail('channel-not-found');
      deps.onChannelGone();
    },

    /** Sends a test push now; one that arrives makes the channel work. */
    async test(userId: string, id: string): Promise<TestResult> {
      const channel = own(userId, id);
      const config = repository.config(channel);
      if (!mayUse(userId, config.server)) fail('bark-server-owner-only');
      const deliveryId = randomUUID();
      const at = now();
      repository.queue({
        id: deliveryId,
        channelId: channel.id,
        alertId: null,
        occurrence: `test:${deliveryId}`,
        kind: 'test',
        dueAt: at,
        now: at,
      });
      const outcome = await sendBark(
        deps.transport,
        config,
        testMessage(config.appUrl),
        deliveryId,
      );
      const done = now();
      if (outcome.kind === 'sent') {
        repository.transaction(() => {
          repository.finish([deliveryId], null, {
            state: 'sent',
            pushId: deliveryId,
            sentAt: done,
            attempted: true,
          });
          repository.setState(channel.id, 'active', done);
          repository.markSuccess(channel.id, done);
        });
        // It may have stopped before (and had its key replaced since): an
        // evaluation resolves that alert.
        if (channel.state !== 'active') deps.onChannelGone();
      } else if (outcome.kind === 'gone') {
        repository.finish([deliveryId], null, {
          state: 'gone',
          errorCode: outcome.code,
          attempted: true,
        });
        repository.setState(channel.id, 'gone', done);
        deps.onChannelGone();
      } else {
        repository.finish([deliveryId], null, {
          state: 'failed',
          errorCode: outcome.code,
          attempted: true,
        });
      }
      repository.pruneTests(channel.id, TESTS_KEPT);
      return {
        status: outcome.kind,
        code: outcome.kind === 'sent' ? null : outcome.code,
      };
    },

    /**
     * Queues a push of each surfaced alert (new, reopened, or changed) to
     * every working channel of every member, at the end of that member's
     * quiet hours if it falls in them. Idempotent per occurrence.
     */
    fanOut(alerts: AlertOccurrence[]) {
      if (alerts.length === 0) return;
      const at = now();
      const due = new Map<string, number>();
      // A stopped phone's alert goes only to its owner's other phones.
      const ownerOf = new Map<string, string | null>();
      for (const alert of alerts) {
        if (alert.type === 'channel.push_stopped') {
          const channelId = alert.dedupeKey.replace(/^channel:/, '');
          ownerOf.set(
            alert.id,
            repository.channelById(channelId)?.userId ?? null,
          );
        }
      }
      for (const channel of repository.memberChannels()) {
        const person = deps.person(channel.userId);
        for (const alert of alerts) {
          const ready =
            alert.type === 'budget.limit'
              ? Math.ceil((at + BUDGET_WAIT_MS) / MINUTE_MS) * MINUTE_MS
              : at;
          const dueAt = sendableAt(ready, person.quietHours, person.timezone);
          const owner = ownerOf.get(alert.id);
          if (owner !== undefined && owner !== channel.userId) continue;
          const queued = repository.queue({
            id: randomUUID(),
            channelId: channel.id,
            alertId: alert.id,
            occurrence: `${alert.id}:${alert.changedAt}`,
            kind: 'alert',
            dueAt,
            now: at,
          });
          if (queued) {
            due.set(channel.id, Math.min(due.get(channel.id) ?? dueAt, dueAt));
          }
        }
      }
      for (const [channelId, dueAt] of due) deps.enqueue(channelId, dueAt);
    },

    /**
     * Sends what is due on one channel. What resolved or was dismissed is
     * suppressed, what is a day late expires, more than a few at once (or
     * past the hourly cap) go as one push. Throws to be retried when Bark
     * is down; `lastAttempt` marks them failed instead.
     */
    async deliver(
      channelId: string,
      lastAttempt: boolean,
    ): Promise<{ retry: string | null }> {
      const channel = repository.channelById(channelId);
      if (!channel) return { retry: null };
      // A phone that stopped, or whose owner left the profile or was
      // disabled, gets nothing more.
      const at = now();
      if (channel.state !== 'active' || !repository.isMember(channel.userId)) {
        repository.closeQueue(
          channel.id,
          { state: channel.state === 'gone' ? 'gone' : 'suppressed' },
          at - CLAIM_STALE_MS,
        );
        scheduleNext(channel.id);
        return { retry: null };
      }
      // A Bark server of one's own, whose person no longer owns the server.
      const config = repository.config(channel);
      if (!mayUse(channel.userId, config.server)) {
        repository.closeQueue(
          channel.id,
          { state: 'suppressed', errorCode: 'BARK_SERVER_OWNER_ONLY' },
          at - CLAIM_STALE_MS,
        );
        scheduleNext(channel.id);
        return { retry: null };
      }
      const person = deps.person(channel.userId);
      const today = localDay(at, person.timezone);
      const views = new Map<string, AlertView>(
        deps.alerts
          .list(channel.userId, at)
          .alerts.map(alert => [alert.id, alert]),
      );

      // Decide and claim in one transaction, so two runs on one channel
      // never send the same push and the cap counts what is in flight.
      const decision = repository.transaction(
        ():
          | { kind: 'none' }
          | { kind: 'later'; until: number }
          | {
              kind: 'send';
              send: { row: DeliveryRow; alert: AlertView }[];
              budget: number;
              claimId: string;
            } => {
          repository.releaseStale(channel.id, at - CLAIM_STALE_MS);
          const send: { row: DeliveryRow; alert: AlertView }[] = [];
          for (const row of repository.due(channel.id, at)) {
            const alert = row.alertId ? views.get(row.alertId) : undefined;
            if (
              !alert ||
              alert.state !== 'open' ||
              alert.isDismissed ||
              isMonthOver(alert, today)
            ) {
              repository.finish([row.id], null, { state: 'suppressed' });
            } else if (at - row.createdAt > STALE_AFTER_MS) {
              repository.finish([row.id], null, { state: 'expired' });
            } else {
              send.push({ row, alert });
            }
          }
          if (send.length === 0) return { kind: 'none' };
          const ids = send.map(item => item.row.id);

          // Quiet hours, again at send time: a push postponed by the cap or
          // retried after a backoff can land inside them.
          const quietUntil = sendableAt(at, person.quietHours, person.timezone);
          if (quietUntil > at) {
            repository.postpone(ids, quietUntil);
            return { kind: 'later', until: quietUntil };
          }

          // The cap: pushes sent in the last hour, and those in flight now.
          const recent = [
            ...repository.pushesSince(channel.id, at - HOUR_MS),
            ...Array.from(
              { length: repository.inFlight(channel.id) },
              () => at,
            ),
          ].sort((a, b) => a - b);
          const budget = PUSHES_PER_HOUR - recent.length;
          if (budget <= 0) {
            // They wait until the oldest push leaves the hour, then go
            // together (quiet hours are checked again then).
            const until = recent[0] + HOUR_MS;
            repository.postpone(ids, until);
            return { kind: 'later', until };
          }
          const claimId = randomUUID();
          repository.claim(ids, claimId, at);
          return { kind: 'send', send, budget, claimId };
        },
      );

      if (decision.kind === 'none') {
        scheduleNext(channel.id);
        return { retry: null };
      }
      if (decision.kind === 'later') {
        deps.enqueue(channel.id, decision.until);
        return { retry: null };
      }
      const { send, budget, claimId } = decision;

      const lockScreen = person.lockScreen;
      const budgets = send.filter(({ alert }) => alert.type === 'budget.limit');
      const together = budgets.length > 1 ? budgets : [];
      const single = send.filter(item => !together.includes(item));
      const count = single.length + (together.length > 0 ? 1 : 0);
      const pushes: { message: BarkMessage; id: string; rows: string[] }[] =
        count > COLLAPSE_OVER || count > budget
          ? [
              {
                message: summaryMessage(
                  send.length,
                  send.reduce<AlertSeverity>(
                    (top, item) =>
                      SEVERITY_RANK[item.alert.severity] > SEVERITY_RANK[top]
                        ? item.alert.severity
                        : top,
                    'info',
                  ),
                  config.appUrl,
                ),
                id: randomUUID(),
                rows: send.map(item => item.row.id),
              },
            ]
          : [
              ...single.map(item => ({
                message: alertMessage(
                  item.alert,
                  lockScreen,
                  config.appUrl,
                  today,
                ),
                // A changed alert replaces its notification on the phone.
                id: item.alert.id,
                rows: [item.row.id],
              })),
              ...(together.length > 0
                ? [
                    {
                      message: budgetsMessage(
                        together.map(({ alert }) => alert),
                        lockScreen,
                        config.appUrl,
                      ),
                      id: randomUUID(),
                      rows: together.map(({ row }) => row.id),
                    },
                  ]
                : []),
            ];

      let retry: string | null = null;
      for (const push of pushes) {
        const outcome = await sendBark(
          deps.transport,
          config,
          push.message,
          push.id,
        );
        const done = now();
        // How many rows this run still held. None: its claim went stale
        // (the machine slept, say) and another run has them, so it stops.
        let held: number;
        if (outcome.kind === 'sent') {
          held = repository.transaction(() => {
            const finished = repository.finish(push.rows, claimId, {
              state: 'sent',
              pushId: randomUUID(),
              sentAt: done,
              attempted: true,
            });
            repository.markSuccess(channel.id, done);
            return finished;
          });
        } else if (outcome.kind === 'gone') {
          stop(
            channel,
            { ids: send.map(item => item.row.id), claimId },
            done,
            outcome.code,
          );
          scheduleNext(channel.id);
          return { retry: null };
        } else if (outcome.kind === 'retry' && !lastAttempt) {
          held = repository.attempted(push.rows, claimId, outcome.code);
          if (held === 0) break;
          retry = outcome.code;
          // The rest of this run's claim was not tried: back to the queue.
          repository.unclaim(
            pushes.slice(pushes.indexOf(push) + 1).flatMap(rest => rest.rows),
            claimId,
          );
          break;
        } else {
          held = repository.finish(push.rows, claimId, {
            state: 'failed',
            errorCode: outcome.code,
            attempted: true,
          });
        }
        if (held === 0) break;
      }
      if (!retry) scheduleNext(channel.id);
      return { retry };
    },
  };
}

export type DeliveryService = ReturnType<typeof createDeliveryService>;
