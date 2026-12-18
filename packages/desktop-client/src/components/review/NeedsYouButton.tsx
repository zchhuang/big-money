import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { useReviewSummary } from '#hooks/useReviewSummary';

import { useReviewLaneState } from './ReviewLaneState';

type NeedsYouButtonProps = {
  /** The accounts the page shows; every account when null. */
  accountIds: readonly string[] | null;
};

/**
 * Opens the review lane in its drawer, where the window has no room for it
 * beside the table. Not there when the lane is docked or nothing waits.
 */
export function NeedsYouButton({ accountIds }: NeedsYouButtonProps) {
  const { t } = useTranslation();
  const lane = useReviewLaneState();
  const counts = useReviewSummary()?.countByAccount;
  if (!lane || lane.isDocked || !counts) return null;
  const count = Object.entries(counts)
    .filter(([account]) => !accountIds || accountIds.includes(account))
    .reduce((sum, [, n]) => sum + n, 0);
  if (count === 0) return null;
  return (
    <Button
      variant="bare"
      onPress={lane.isOpen ? lane.close : lane.open}
      aria-expanded={lane.isOpen}
      aria-label={t('Needs you, {{count}} to review', { count })}
    >
      <Trans>Needs you</Trans>
      <span style={{ ...styles.tnum, marginLeft: 6, color: theme.warningText }}>
        {count}
      </span>
    </Button>
  );
}
