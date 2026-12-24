import type { PortfolioMoney } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import { formatPercent } from './portfolioFigures';
import type { TargetDistance } from './watchlistRows';

/** Exact decimal text of an amount, at least to the cent: `42.50`. */
export function decimalOfMoney(money: PortfolioMoney): string {
  const negative = money.minor.startsWith('-');
  const digits = (negative ? money.minor.slice(1) : money.minor).padStart(
    money.scale + 1,
    '0',
  );
  const whole = digits.slice(0, digits.length - money.scale);
  const fraction = digits
    .slice(digits.length - money.scale)
    .replace(/0+$/, '')
    .padEnd(2, '0');
  return `${negative ? '-' : ''}${whole}${money.scale > 0 ? `.${fraction}` : ''}`;
}

/** "−8.4% to go", or "Reached". */
export function distanceText(t: TFunction, distance: TargetDistance): string {
  return distance.isReached
    ? t('Reached')
    : t('{{percent}} to go', {
        percent: formatPercent(distance.percent, { digits: 1, signed: true }),
      });
}

/** "Falls to 42.50", "Rises to 60.00". */
export function targetText(
  t: TFunction,
  direction: 'below' | 'above',
  price: string,
): string {
  return direction === 'below'
    ? t('Falls to {{price}}', { price })
    : t('Rises to {{price}}', { price });
}
