import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioAccountSummary } from '@actual-app/core/types/models';

import { WealthPanel } from '#components/wealth/WealthPanel';
import { useLocale } from '#hooks/useLocale';

import { FactRow } from './FactRow';

type FreshnessPanelProps = {
  account: PortfolioAccountSummary;
  /** The last day its activity was read for. */
  activityThrough: string | null;
};

/** How old each part of the account is. */
export function FreshnessPanel({
  account,
  activityThrough,
}: FreshnessPanelProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { asOf, priceAsOf, stale } = account;
  const day = (date: string | null) =>
    date === null
      ? t('unknown')
      : monthUtils.format(date, 'MMM d, yyyy', locale);

  return (
    <WealthPanel title={t('How fresh is it?')}>
      <dl style={{ ...styles.tnum, display: 'grid', gap: 8, margin: 0 }}>
        <FactRow label={t('Last read from the broker')}>
          {asOf === null
            ? t('never')
            : monthUtils.format(new Date(asOf), 'MMM d, p', locale)}
        </FactRow>
        <FactRow label={t('Oldest price')}>{day(priceAsOf)}</FactRow>
        <FactRow label={t('Activity read through')}>
          {activityThrough === null ? t('never') : day(activityThrough)}
        </FactRow>
      </dl>
      {stale && (
        <span style={{ fontSize: 12, color: theme.warningText }}>
          {stale.reason === 'price-old'
            ? `! ${t('prices out of date')}`
            : `! ${t('not in last refresh')}`}
        </span>
      )}
    </WealthPanel>
  );
}
