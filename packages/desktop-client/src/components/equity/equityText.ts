import type {
  EquityCompanyInput,
  EquityGrantKind,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import {
  formatPrice,
  formatQuantity,
} from '#components/portfolio/portfolioFigures';

export function grantKindLabel(t: TFunction, kind: EquityGrantKind) {
  switch (kind) {
    case 'option':
      return t('Stock options');
    case 'rsu':
      return t('RSUs');
    default:
      return t('Shares owned');
  }
}

export function priceBasisLabel(
  t: TFunction,
  basis: EquityCompanyInput['priceBasis'],
) {
  switch (basis) {
    case 'fmv-409a':
      return t('409A value');
    case 'preferred':
      return t('Preferred price');
    case 'estimate':
      return t('My estimate');
    default:
      return '';
  }
}

/** A price per share entered as text, in dollars: "$12.50". */
export function formatPerShare(decimal: string) {
  const [whole, fraction = ''] = decimal.split('.');
  return `$${formatPrice(
    { code: 'USD', units: `${whole}${fraction}`, scale: fraction.length },
    'USD',
  )}`;
}

/** A whole number of shares: "4,800". */
export function formatShares(shares: number) {
  return formatQuantity({ units: String(shares), scale: 0 });
}

/** Why a change was refused, in words. */
export function describeEquityError(t: TFunction, reason: string) {
  switch (reason) {
    case 'invalid-equity-name':
      return t('Give the company a name.');
    case 'invalid-equity-price':
      return t('Enter the price per share as a number, like 12.50.');
    case 'invalid-equity-date':
      return t('Enter a date.');
    case 'invalid-equity-price-basis':
      return t('Say where the price comes from.');
    case 'invalid-equity-shares':
      return t('Enter a whole number of shares.');
    case 'invalid-equity-strike':
      return t('Options need a strike price; RSUs and shares have none.');
    case 'invalid-equity-vesting':
      return t(
        'The vesting length and cliff must be whole steps of how often it vests.',
      );
    case 'invalid-equity-document-type':
      return t('Only PDF, PNG or JPEG files can be kept.');
    case 'equity-document-too-large':
      return t('That file is over 10 MB.');
    case 'equity-document-limit':
      return t('A grant keeps at most 10 documents.');
    case 'equity-company-not-found':
    case 'equity-grant-not-found':
    case 'equity-document-not-found':
      return t('It was removed, perhaps on another device.');
    case 'network-failure':
      return t('The server could not be reached.');
    default:
      return t('That did not work ({{reason}}).', { reason });
  }
}
