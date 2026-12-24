import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import type { MarketAssetType } from '@actual-app/core/types/models';

import { useNavigate } from '#hooks/useNavigate';

import { planOrderPath } from './PortfolioLink';

/**
 * Opens the trade log with a new order for this ticker filled in. Big
 * Money only logs the order; the user places it at their broker.
 */
export function PlanOrderButton({
  symbol,
  assetType,
  watchlistItemId = null,
  isBare = false,
}: {
  symbol: string;
  assetType: MarketAssetType | null;
  watchlistItemId?: string | null;
  /** As a row's own small action, not a button with a line around it. */
  isBare?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Button
      variant="bare"
      aria-label={t('Plan an order for {{symbol}}', { symbol })}
      onPress={() =>
        void navigate(planOrderPath({ symbol, assetType, watchlistItemId }))
      }
      style={
        isBare
          ? { fontSize: 12, color: theme.pageTextSubdued }
          : {
              padding: '4px 8px',
              border: `1px solid ${theme.tableBorder}`,
              color: theme.pageTextSubdued,
            }
      }
    >
      <Trans>Plan order</Trans>
    </Button>
  );
}
