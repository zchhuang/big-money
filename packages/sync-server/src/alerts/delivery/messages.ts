// What a push says (W10 M3). Pure. `detailed` (the default, the owner's
// choice) names amounts, merchants and accounts; `generic` says only what
// kind of thing happened. Either way it travels inside Bark's ciphertext.
import type { AlertSeverity, AlertView } from '#alerts/models';
import type { Money } from '#financial/models';

import type { BarkLevel, BarkMessage } from './bark';

export type LockScreen = 'detailed' | 'generic';

const LEVELS: Record<AlertSeverity, BarkLevel> = {
  action: 'timeSensitive',
  warning: 'active',
  info: 'passive',
};

/** An exact amount in US English: "$1,234.50", "-$25.00", "€9.99". */
export function formatMoney(amount: Money): string {
  const minor = BigInt(amount.minor);
  const negative = minor < 0n;
  const digits = (negative ? -minor : minor)
    .toString()
    .padStart(amount.scale + 1, '0');
  const whole = digits.slice(0, digits.length - amount.scale);
  const fraction = digits.slice(digits.length - amount.scale);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const number = amount.scale > 0 ? `${grouped}.${fraction}` : grouped;
  let symbol = amount.code;
  let before = true;
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: amount.code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(1);
    const at = parts.findIndex(part => part.type === 'currency');
    if (at >= 0) {
      symbol = parts[at].value;
      before = at < parts.findIndex(part => part.type === 'integer');
    }
  } catch {
    // An unknown code: written out after the number.
    before = false;
  }
  const text = before ? `${symbol}${number}` : `${number} ${symbol}`;
  return negative ? `-${text}` : text;
}

function absolute(amount: Money): Money {
  return { ...amount, minor: amount.minor.replace(/^-/, '') };
}

/** The alert's own words, before the lock-screen choice. */
function detailed(alert: AlertView): { title: string; body: string } {
  const payload = alert.payload;
  switch (alert.type) {
    case 'connection.attention': {
      if ('connectionId' in payload && 'institutionName' in payload) {
        return {
          title: payload.institutionName ?? 'A bank connection',
          body:
            'action' in payload && payload.action === 'reauthorize'
              ? 'Sign in to this bank again to resume collecting.'
              : 'This bank connection needs you.',
        };
      }
      break;
    }
    case 'transaction.large': {
      if ('kind' in payload && payload.kind === 'transaction') {
        const where = payload.merchant.trim() || 'Large transaction';
        return {
          title: `${formatMoney(absolute(payload.amount))} at ${where}`,
          body: `${payload.pending ? 'Pending on' : 'On'} ${payload.accountName}.`,
        };
      }
      if ('kind' in payload && payload.kind === 'batch') {
        const count = payload.transactionIds.length;
        return {
          title: `${count} large transactions`,
          body: payload.institutionName
            ? `At ${payload.institutionName}.`
            : 'Open Big Money to see them.',
        };
      }
      break;
    }
    case 'balance.low': {
      if ('accountName' in payload && 'balance' in payload) {
        return {
          title: `${payload.accountName} is low`,
          body: `${formatMoney(payload.balance)}, below the ${formatMoney(payload.threshold)} you set.`,
        };
      }
      break;
    }
    case 'backup.attention':
      return {
        title: 'Server backups need you',
        body: 'Open Big Money to see what went wrong.',
      };
    case 'backup.key-changed':
      return {
        title: 'Backup key changed',
        body: 'Keep the old private key: backups made before need it.',
      };
    case 'channel.push_stopped': {
      const label = 'label' in payload ? payload.label : 'a phone';
      return {
        title: 'Phone notifications stopped',
        body: `${label} no longer receives them. Set it up again in Settings.`,
      };
    }
    default:
      // A new alert type needs its own words here.
      alert.type satisfies never;
  }
  return { title: 'Big Money', body: 'Something needs you.' };
}

/** Says what kind of thing happened, and nothing of it. */
const GENERIC: Record<AlertView['type'], { title: string; body: string }> = {
  'connection.attention': {
    title: 'A bank connection needs you',
    body: 'Open Big Money to see it.',
  },
  'transaction.large': {
    title: 'A large transaction',
    body: 'Open Big Money to see it.',
  },
  'balance.low': {
    title: 'A balance is low',
    body: 'Open Big Money to see it.',
  },
  'backup.attention': {
    title: 'Server backups need you',
    body: 'Open Big Money to see it.',
  },
  'backup.key-changed': {
    title: 'Backup key changed',
    body: 'Open Big Money to see it.',
  },
  'channel.push_stopped': {
    title: 'Phone notifications stopped',
    body: 'Open Big Money to see it.',
  },
};

/** The link a tap opens: the alert, by id only. */
export function alertUrl(appUrl: string, alertId: string) {
  return `${appUrl}/inbox?alert=${encodeURIComponent(alertId)}`;
}

export function alertMessage(
  alert: AlertView,
  lockScreen: LockScreen,
  appUrl: string,
): BarkMessage {
  const text = lockScreen === 'generic' ? GENERIC[alert.type] : detailed(alert);
  return {
    ...text,
    level: LEVELS[alert.severity],
    url: alertUrl(appUrl, alert.id),
  };
}

/** Several alerts at once: one push, not one each. */
export function summaryMessage(
  count: number,
  severity: AlertSeverity,
  appUrl: string,
): BarkMessage {
  return {
    title: `${count} new alerts`,
    body: 'Open Big Money to see them.',
    level: LEVELS[severity],
    url: `${appUrl}/inbox`,
  };
}

export function testMessage(appUrl: string): BarkMessage {
  return {
    title: 'Big Money test',
    body: 'Phone notifications work. Alerts will arrive here.',
    level: 'active',
    url: `${appUrl}/inbox`,
  };
}
