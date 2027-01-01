// What a push says (W10 M3). Pure. `detailed` (the default, the owner's
// choice) names amounts, merchants and accounts; `generic` says only what
// kind of thing happened. Either way it travels inside Bark's ciphertext.
import type {
  AlertSeverity,
  AlertView,
  BillAttentionPayload,
  BudgetLimitPayload,
  HeldAttentionPayload,
} from '#alerts/models';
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

/** The days after `today` in a budget's month; negative once it is over. */
export function daysLeftIn(month: string, today: string) {
  const [year, number] = month.split('-').map(Number);
  // Day 0 of the next month is the last of this one.
  return Math.round(
    (Date.UTC(year, number, 0) - Date.parse(today)) / 86_400_000,
  );
}

/** What is left once the scheduled payments are made; below zero, over. */
function leftOf({ spent, limit, due }: BudgetLimitPayload): Money {
  const minor = BigInt(limit.minor) - BigInt(spent.minor) - BigInt(due.minor);
  return { ...limit, minor: minor.toString() };
}

function budgetText(
  payload: BudgetLimitPayload,
  today: string,
): { title: string; body: string } {
  const { categoryName, spent, limit, due } = payload;
  const name = categoryName ?? 'This month';
  const left = leftOf(payload);
  const isOver = BigInt(left.minor) < 0n;
  // Only the payments still to come put it over.
  const isComing = isOver && BigInt(spent.minor) <= BigInt(limit.minor);
  const days = daysLeftIn(payload.month, today);
  const coming =
    BigInt(due.minor) > 0n
      ? `, with ${formatMoney(due)} of scheduled payments to come`
      : '';
  return {
    title: isOver
      ? `${name} ${isComing ? 'will be' : 'is'} ${formatMoney(absolute(left))} over budget`
      : BigInt(left.minor) === 0n
        ? `${name}: nothing left`
        : `${name}: ${formatMoney(left)} left`,
    body: `${formatMoney(spent)} of ${formatMoney(limit)} spent${coming}. ${
      days <= 0
        ? 'Last day of the month.'
        : `${days} ${days === 1 ? 'day' : 'days'} left in the month.`
    }`,
  };
}

/** "Dec 22": a day without a time zone, whichever year it is in. */
function formatDay(day: string) {
  return new Date(day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function billText(payload: BillAttentionPayload): {
  title: string;
  body: string;
} {
  const { name, reason, amount, isAbout, accountName, short } = payload;
  const day = formatDay(payload.date);
  const sum = amount && `${isAbout ? 'About ' : ''}${formatMoney(amount)}`;
  if (reason === 'overdue') {
    return {
      title: `${name} looks overdue`,
      body: `${sum ? `${sum} was due` : 'It was due'} ${day}, and no payment has shown up.`,
    };
  }
  return {
    title: `${accountName ?? 'The account'} looks ${short ? `${formatMoney(short)} ` : ''}short for ${name}`,
    body: `${sum ? `${sum} is due` : 'It is due'} ${day}.`,
  };
}

function heldText({ count, accountNames }: HeldAttentionPayload): {
  title: string;
  body: string;
} {
  const where =
    accountNames.length === 0
      ? ''
      : accountNames.length > 2
        ? `In ${accountNames.length} accounts. `
        : `In ${accountNames.join(' and ')}. `;
  return {
    title:
      count === 1
        ? 'A bank change was held back'
        : `${count} bank changes are held back`,
    body: `${where}Review says why, and what lets ${count === 1 ? 'it' : 'each one'} in.`,
  };
}

/** The alert's own words, before the lock-screen choice. */
function detailed(
  alert: AlertView,
  today: string,
): { title: string; body: string } {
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
    case 'budget.limit': {
      if ('month' in payload) return budgetText(payload, today);
      break;
    }
    case 'bill.attention': {
      if ('scheduleId' in payload) return billText(payload);
      break;
    }
    case 'held.attention': {
      if ('accountNames' in payload) return heldText(payload);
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
  'budget.limit': {
    title: 'A budget is close to its limit, or over it',
    body: 'Open Big Money to see it.',
  },
  'bill.attention': {
    title: 'A bill needs you',
    body: 'Open Big Money to see it.',
  },
  'held.attention': {
    title: 'Bank changes were held back',
    body: 'Open Big Money to see them.',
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

/** The link a tap opens, by ids only: the alert, or the budget it is about. */
export function alertUrl(appUrl: string, { id, payload }: AlertView) {
  const alert = `alert=${encodeURIComponent(id)}`;
  if (!('month' in payload)) return `${appUrl}/inbox?${alert}`;
  return payload.categoryId === null
    ? `${appUrl}/budget?${alert}`
    : `${appUrl}/budget?category=${encodeURIComponent(payload.categoryId)}&${alert}`;
}

export function alertMessage(
  alert: AlertView,
  lockScreen: LockScreen,
  appUrl: string,
  /** The person's own day. */
  today: string,
): BarkMessage {
  const text =
    lockScreen === 'generic' ? GENERIC[alert.type] : detailed(alert, today);
  return {
    ...text,
    level: LEVELS[alert.severity],
    url: alertUrl(appUrl, alert),
  };
}

/** How many budgets one push names before it only counts the rest. */
const BUDGETS_NAMED = 4;

/** Several budgets crossed at once, as after a bank refresh: one push. */
export function budgetsMessage(
  alerts: readonly AlertView[],
  lockScreen: LockScreen,
  appUrl: string,
): BarkMessage {
  const payloads = alerts.flatMap(({ payload }) =>
    'month' in payload ? [payload] : [],
  );
  const named = payloads.slice(0, BUDGETS_NAMED).map(payload => {
    const left = leftOf(payload);
    const amount = formatMoney(absolute(left));
    return `${payload.categoryName ?? 'This month'}: ${amount} ${BigInt(left.minor) < 0n ? 'over' : 'left'}`;
  });
  const more = payloads.length - named.length;
  return {
    title:
      lockScreen === 'generic'
        ? 'Budgets are close to their limit, or over it'
        : `${payloads.length} budgets are close to their limit, or over it`,
    body:
      lockScreen === 'generic'
        ? 'Open Big Money to see them.'
        : [...named, ...(more > 0 ? [`and ${more} more`] : [])].join('\n'),
    level: alerts.some(({ severity }) => severity === 'warning')
      ? LEVELS.warning
      : LEVELS.info,
    url: `${appUrl}/inbox`,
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
