import type {
  AlertEntity,
  AlertMoney,
  BackupProblem,
  BankConnectionHealth,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import {
  connectionHint,
  connectionStatus,
  formatAge,
} from '#components/banksync/connectionStatus';
import type { StatusTone } from '#components/banksync/connectionStatus';

export type AlertText = {
  title: string;
  status: { label: string; tone: StatusTone };
  /** What is wrong and what fixes it; null when nothing needs saying. */
  hint: string | null;
  /** When it opened, or when it was resolved. */
  when: string;
};

type ConnectionAlert = Extract<AlertEntity, { type: 'connection.attention' }>;
type LargeAlert = Extract<AlertEntity, { type: 'transaction.large' }>;
type LowAlert = Extract<AlertEntity, { type: 'balance.low' }>;

// The alert carries the connection's health fields as Connections read them;
// the times Connections shows beside them are not part of the alert.
function healthOf(alert: ConnectionAlert): BankConnectionHealth {
  const { state, action, code } = alert.payload;
  return {
    state,
    action,
    code,
    message: null,
    lastSuccessAt: null,
    lastFailureAt: null,
    nextRunAt: null,
  };
}

function since(t: TFunction, alert: AlertEntity, now: number): string {
  return now - Date.parse(alert.openedAt) < 60_000
    ? t('since just now')
    : t('since {{age}} ago', { age: formatAge(t, alert.openedAt, now) });
}

// The same fixed phrases the server logs (sync-server backups/problems.ts):
// never a path or a host name.
function backupProblemPhrase(t: TFunction, problem: BackupProblem): string {
  switch (problem) {
    case 'key':
      return t('The backup key is missing or not valid.');
    case 'folder':
      return t('No backup folder is set.');
    case 'space':
      return t('The backup folder is full.');
    case 'access':
      return t("The server can't write to the backup folder.");
    case 'offsite':
      return t(
        'The off-site copy could not be uploaded; the local backups are fine.',
      );
    case 'offsite-skipped':
      return t(
        'Some backups could not be uploaded off-site; the others are there.',
      );
    case 'other':
      return t('The backup could not be made.');
    default:
      problem satisfies never;
      return t('The backup could not be made.');
  }
}

/** An exact amount in its own currency, as money out (no minus sign). */
export function formatOutflow(amount: AlertMoney, language: string) {
  const minor = BigInt(amount.minor);
  return formatMoney(
    { ...amount, minor: (minor < 0n ? -minor : minor).toString() },
    language,
  );
}

/** An exact amount in its own currency, with its sign. */
export function formatMoney(amount: AlertMoney, language: string) {
  const minor = BigInt(amount.minor);
  const sign = minor < 0n ? '-' : '';
  const units = minor < 0n ? -minor : minor;
  const divisor = 10n ** BigInt(amount.scale);
  const whole = units / divisor;
  const fraction = (units % divisor).toString().padStart(amount.scale, '0');
  const decimal = `${sign}${amount.scale > 0 ? `${whole}.${fraction}` : whole}`;
  try {
    return new Intl.NumberFormat(language, {
      style: 'currency',
      currency: amount.code,
      minimumFractionDigits: amount.scale,
      maximumFractionDigits: amount.scale,
      // Exact for any amount below 2^53 minor units, at its own scale.
    }).format(Number(decimal));
  } catch {
    return `${decimal} ${amount.code}`;
  }
}

function largeText(
  t: TFunction,
  payload: LargeAlert['payload'],
  language: string,
): Pick<AlertText, 'title' | 'hint'> & { label: string } {
  if (payload.kind === 'batch') {
    const count = payload.transactionIds.length;
    return {
      title: t('{{count}} more large transactions', { count }),
      label: t('{{count}} more', { count }),
      hint: payload.institutionName
        ? t(
            'They arrived together from {{institution}}. Check them in your accounts.',
            { institution: payload.institutionName },
          )
        : t('They arrived together. Check them in your accounts.'),
    };
  }
  const { merchant, accountName, pending, amount } = payload;
  return {
    title: merchant.trim() || t('Large transaction'),
    label: formatOutflow(amount, language),
    hint: pending
      ? t('A large charge on {{account}}, still pending.', {
          account: accountName,
        })
      : t('A large charge on {{account}}.', { account: accountName }),
  };
}

function describeLarge(
  t: TFunction,
  alert: LargeAlert,
  now: number,
  language: string,
): AlertText {
  const { title, label, hint } = largeText(t, alert.payload, language);
  return {
    title,
    status: { label, tone: alert.state === 'open' ? 'attention' : 'quiet' },
    hint,
    when: openedOrResolved(t, alert, now),
  };
}

function resolvedWhen(t: TFunction, resolvedAt: string, now: number) {
  return now - Date.parse(resolvedAt) < 60_000
    ? t('resolved just now')
    : t('resolved {{age}} ago', { age: formatAge(t, resolvedAt, now) });
}

function openedOrResolved(t: TFunction, alert: AlertEntity, now: number) {
  return alert.state === 'resolved' && alert.resolvedAt
    ? resolvedWhen(t, alert.resolvedAt, now)
    : now - Date.parse(alert.openedAt) < 60_000
      ? t('just now')
      : t('{{age}} ago', { age: formatAge(t, alert.openedAt, now) });
}

function describeLow(
  t: TFunction,
  alert: LowAlert,
  now: number,
  language: string,
): AlertText {
  const { accountName, balance } = alert.payload;
  return {
    title: accountName,
    status: {
      label: formatMoney(balance, language),
      tone: alert.state === 'open' ? 'attention' : 'quiet',
    },
    hint: lowHint(t, alert, language),
    when: openedOrResolved(t, alert, now),
  };
}

/** `a` below `b`, exactly, in the same currency. */
function isBelow(a: AlertMoney, b: AlertMoney) {
  const scale = Math.max(a.scale, b.scale);
  return (
    BigInt(a.minor) * 10n ** BigInt(scale - a.scale) <
    BigInt(b.minor) * 10n ** BigInt(scale - b.scale)
  );
}

function lowHint(t: TFunction, alert: LowAlert, language: string) {
  const { balance, threshold, recoversAt, ended } = alert.payload;
  if (alert.state === 'open') {
    // Back over the threshold, but not yet clear of it: still open.
    return isBelow(balance, threshold)
      ? t('Below the {{threshold}} you set.', {
          threshold: formatMoney(threshold, language),
        })
      : t('Not yet back above {{amount}}.', {
          amount: formatMoney(recoversAt, language),
        });
  }
  switch (ended) {
    case 'recovered':
      return t('Back to {{balance}}.', {
        balance: formatMoney(balance, language),
      });
    case 'unwatched':
      return t('No longer watched.');
    case 'turned-off':
      return t('Low-balance alerts were turned off.');
    default:
      return t('No longer low.');
  }
}

/**
 * An alert in the app's words. A connection alert uses the same functions
 * as its row on Connections, so the two always say the same thing.
 */
export function describeAlert(
  t: TFunction,
  alert: AlertEntity,
  now: number,
  language = 'en',
): AlertText {
  if (alert.type === 'transaction.large') {
    return describeLarge(t, alert, now, language);
  }
  if (alert.type === 'backup.key-changed') {
    const date = new Date(alert.payload.changedAt).toLocaleDateString(
      language,
      { year: 'numeric', month: 'short', day: 'numeric' },
    );
    return {
      title: t('Backup key changed'),
      status: { label: t('key changed'), tone: 'quiet' },
      hint: t('Keep your old key: backups made before {{date}} need it.', {
        date,
      }),
      when: openedOrResolved(t, alert, now),
    };
  }
  if (alert.type === 'balance.low') {
    return describeLow(t, alert, now, language);
  }
  const resolvedAt = alert.state === 'resolved' ? alert.resolvedAt : null;

  if (alert.type === 'channel.push_stopped') {
    const title = alert.payload.label;
    if (resolvedAt) {
      return {
        title,
        status: { label: t('resolved'), tone: 'ok' },
        hint: t('Phone notifications are working again.'),
        when: resolvedWhen(t, resolvedAt, now),
      };
    }
    return {
      title,
      status: { label: `! ${t('notifications stopped')}`, tone: 'attention' },
      hint: t(
        'Bark no longer knows this phone. Add it again in Settings with its new push URL.',
      ),
      when: since(t, alert, now),
    };
  }

  if (alert.type === 'backup.attention') {
    const title = t('Server backups');
    if (resolvedAt) {
      return {
        title,
        status: { label: t('resolved'), tone: 'ok' },
        // Fixed, or turned off in Settings: either way, nothing to do.
        hint: t('Backups no longer need attention.'),
        when: resolvedWhen(t, resolvedAt, now),
      };
    }
    const { reason, code, lastSuccessAt, skipped } = alert.payload;
    if (reason === 'no-key') {
      return {
        title,
        status: { label: `! ${t('not set up')}`, tone: 'attention' },
        hint: t(
          'Backups are on, but no backup key is saved yet. Open Settings to save one.',
        ),
        when: since(t, alert, now),
      };
    }
    if (code === 'offsite-skipped') {
      return {
        title,
        status: { label: `! ${t('not all off-site')}`, tone: 'attention' },
        hint: t(
          '{{count}} backups could not be uploaded off-site; the others are there. Check the server log or /health for details.',
          { count: skipped ?? 1 },
        ),
        when: since(t, alert, now),
      };
    }
    const failed = reason === 'failed';
    const lastBackup = lastSuccessAt
      ? t('The last backup was {{age}} ago.', {
          age: formatAge(t, lastSuccessAt, now),
        })
      : t('No backup has been made yet.');
    return {
      title,
      status: failed
        ? { label: `! ${t('backup failed')}`, tone: 'error' }
        : { label: `! ${t('backup overdue')}`, tone: 'attention' },
      hint: `${failed ? `${backupProblemPhrase(t, code ?? 'other')} ` : ''}${lastBackup} ${t('Check the server log or /health for details.')}`,
      when: since(t, alert, now),
    };
  }

  const title = alert.payload.institutionName ?? t('Bank connection');
  if (resolvedAt) {
    return {
      title,
      status: { label: t('resolved'), tone: 'ok' },
      hint: t('This connection is working again.'),
      when: resolvedWhen(t, resolvedAt, now),
    };
  }
  const health = healthOf(alert);
  return {
    title,
    status: connectionStatus(t, health, now),
    hint: connectionHint(t, health),
    when: since(t, alert, now),
  };
}
