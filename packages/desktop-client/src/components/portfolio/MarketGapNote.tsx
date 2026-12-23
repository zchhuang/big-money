import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

import { settingPath } from '#components/settings/settingsAnchors';

import { PortfolioLink } from './PortfolioLink';
import type { MarketGap } from './queries';

type MarketGapNoteProps = {
  reason: MarketGap;
  symbol: string;
  /** Said after the reason, such as what is drawn instead. */
  after?: string;
};

/**
 * Why market data has nothing to show, in a sentence, with the way to
 * Settings when a key is missing.
 */
export function MarketGapNote({ reason, symbol, after }: MarketGapNoteProps) {
  const { t } = useTranslation();
  const sentences: Record<MarketGap, string> = {
    'no-key': t(
      'Prices from market data need a Tiingo key, saved in Settings, General, Market data.',
    ),
    'not-found': t('Market data has no prices for {{symbol}}.', { symbol }),
    limit: t(
      "The Tiingo key's allowance is used up for now (50 requests an hour, 1,000 a day). Try again later.",
    ),
    plan: t(
      'Prices during the day need a Tiingo plan that includes IEX intraday data. The daily ranges still work.',
    ),
    'no-intraday': t(
      '{{symbol}} has no prices during the day. The daily ranges still work.',
      { symbol },
    ),
    unavailable: t('Market data could not be reached.'),
  };
  return (
    <span role="note" style={{ fontSize: 12, color: theme.pageTextSubdued }}>
      {sentences[reason]}
      {after && ` ${after}`}
      {reason === 'no-key' && (
        <>
          {' '}
          <PortfolioLink to={settingPath('market-data')}>
            <Trans>Open Settings</Trans>
          </PortfolioLink>
        </>
      )}
    </span>
  );
}
