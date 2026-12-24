import type {
  PortfolioMoney,
  TradeOrder,
  TradeOrderSide,
  TradeOrderStatus,
  TradeOrderTimeInForce,
  TradeOrderType,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import { formatPrice, formatQuantity } from './portfolioFigures';

export function sideLabel(t: TFunction, side: TradeOrderSide): string {
  switch (side) {
    case 'buy':
      return t('Buy');
    case 'sell':
      return t('Sell');
    case 'sell-short':
      return t('Sell short');
    case 'buy-to-cover':
      return t('Buy to cover');
    default: {
      const unknown: never = side;
      return unknown;
    }
  }
}

export function typeLabel(t: TFunction, type: TradeOrderType): string {
  switch (type) {
    case 'market':
      return t('Market');
    case 'limit':
      return t('Limit');
    case 'stop':
      return t('Stop');
    case 'stop-limit':
      return t('Stop limit');
    case 'trailing-stop':
      return t('Trailing stop');
    default: {
      const unknown: never = type;
      return unknown;
    }
  }
}

export function statusLabel(t: TFunction, status: TradeOrderStatus): string {
  switch (status) {
    case 'planned':
      return t('Planned');
    case 'placed':
      return t('Placed');
    case 'partially-filled':
      return t('Partly filled');
    case 'filled':
      return t('Filled');
    case 'cancelled':
      return t('Cancelled');
    case 'expired':
      return t('Expired');
    case 'rejected':
      return t('Rejected');
    default: {
      const unknown: never = status;
      return unknown;
    }
  }
}

export function timeInForceLabel(
  t: TFunction,
  kind: TradeOrderTimeInForce['kind'],
): string {
  switch (kind) {
    case 'day':
      return t('Day');
    case 'gtc':
      return t('Good till cancelled');
    case 'good-till':
      return t('Good till a date');
    default: {
      const unknown: never = kind;
      return unknown;
    }
  }
}

/** A price as the screens show one: `1,234.50`. */
function decimalOfMoney(money: PortfolioMoney): string {
  return formatPrice(
    { code: money.code, scale: money.scale, units: money.minor },
    money.code,
  );
}

const dollars = (money: PortfolioMoney) => `$${decimalOfMoney(money)}`;

/** "10 shares", "2.5 shares" or "$500.00". */
export function sizeText(t: TFunction, order: Pick<TradeOrder, 'size'>) {
  if (order.size.kind === 'amount') return dollars(order.size.amount);
  const quantity = formatQuantity(order.size.quantity);
  return quantity === '1'
    ? t('1 share')
    : t('{{quantity}} shares', { quantity });
}

/** "Market", "Limit 41.50", "Stop 40.00 · limit 39.50", "Trailing stop 5%". */
export function pricingText(t: TFunction, order: Pick<TradeOrder, 'pricing'>) {
  const { pricing } = order;
  switch (pricing.type) {
    case 'market':
      return t('Market');
    case 'limit':
      return t('Limit {{price}}', { price: decimalOfMoney(pricing.limit) });
    case 'stop':
      return t('Stop {{price}}', { price: decimalOfMoney(pricing.stop) });
    case 'stop-limit':
      return t('Stop {{stop}} · limit {{limit}}', {
        stop: decimalOfMoney(pricing.stop),
        limit: decimalOfMoney(pricing.limit),
      });
    case 'trailing-stop':
      return t('Trailing stop {{trail}}', {
        trail:
          pricing.trail.kind === 'percent'
            ? `${pricing.trail.percent}%`
            : dollars(pricing.trail.amount),
      });
    default: {
      const unknown: never = pricing;
      return String(unknown);
    }
  }
}

/** "Day", "GTC", "Till Dec 31". */
export function timeInForceText(
  t: TFunction,
  order: Pick<TradeOrder, 'timeInForce'>,
  formatDay: (date: string) => string,
) {
  const { timeInForce } = order;
  switch (timeInForce.kind) {
    case 'day':
      return t('Day');
    case 'gtc':
      return t('GTC');
    case 'good-till':
      return t('Till {{date}}', { date: formatDay(timeInForce.date) });
    default: {
      const unknown: never = timeInForce;
      return String(unknown);
    }
  }
}

/** A refusal from the server, in a sentence. */
export function tradeOrderErrorText(t: TFunction, reason: string): string {
  switch (reason) {
    case 'invalid-trade-order-account':
      return t('Choose the account the order is for.');
    case 'invalid-trade-order-symbol':
      return t('A ticker is letters and digits, such as VTI.');
    case 'invalid-trade-order-size':
      return t(
        'Enter a number of shares above zero (to six places), or a dollar amount to the cent.',
      );
    case 'invalid-trade-order-limit':
      return t('A limit price is a price above zero, such as 42.50.');
    case 'invalid-trade-order-stop':
      return t('A stop price is a price above zero, such as 40.00.');
    case 'invalid-trade-order-trail':
      return t('A trail is a dollar amount, or a percent under 100.');
    case 'invalid-trade-order-good-till':
      return t('Choose the last day the order is good for.');
    case 'invalid-trade-order-placed-at':
      return t('That is not a time.');
    case 'invalid-trade-order-broker-id':
      return t('An order number is letters, digits and dashes, at most 40.');
    case 'invalid-trade-order-rationale':
    case 'invalid-trade-order-notes':
      return t('A note can be at most 2,000 characters.');
    case 'trade-order-limit':
      return t('The log holds at most 5,000 orders.');
    case 'trade-order-not-found':
      return t('That order is no longer there. The log has been read again.');
    default:
      return t('The server could not save that. Try again.');
  }
}
