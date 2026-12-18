import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useParams } from 'react-router';

import { View } from '@actual-app/components/view';

import { PageFrame } from '#components/PageFrame';
import { ReviewDrawer } from '#components/review/ReviewDrawer';
import { ReviewLane } from '#components/review/ReviewLane';
import { ReviewLaneStateContext } from '#components/review/ReviewLaneState';
import type { ReviewLaneState } from '#components/review/ReviewLaneState';
import { ReviewPairProvider } from '#components/review/ReviewPair';
import { useWealth } from '#components/wealth/useWealth';
import { useAccounts } from '#hooks/useAccounts';
import { useHasAccountList } from '#hooks/useHasAccountList';
import { useWideLayout } from '#hooks/useWideLayout';

import { AccountList } from './AccountList';
import { AccountsWealthContext } from './accountsWealth';

/**
 * The account list, the account page, and the review lane beside it: docked
 * from 1800px, in a drawer below that (DESIGN.md, Accounts, Review lane).
 */
export function DesktopAccountsLayout() {
  const { t } = useTranslation();
  const wealth = useWealth({ isSecondary: true });
  const hasList = useHasAccountList();
  const { isWide, isExtraWide } = useWideLayout();
  const location = useLocation();
  const { id } = useParams();
  const { data: accounts = [] } = useAccounts();
  const account = accounts.find(a => a.id === id);
  // A link to Review opens the lane: /review, "See them", a count.
  const [isOpen, setIsOpen] = useState(
    () => !!location.state?.openReview || !!location.state?.showAutomatic,
  );
  const wantsReview =
    !!location.state?.openReview || !!location.state?.showAutomatic;
  // Also when the link is followed from an account page already open.
  useEffect(() => {
    if (wantsReview) setIsOpen(true);
  }, [wantsReview, location.key]);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const lane = useMemo<ReviewLaneState>(
    () => ({ isDocked: isWide, isOpen, open, close }),
    [isWide, isOpen, open, close],
  );
  // One account's page lists its own; the others list every account.
  const accountIds = useMemo(() => (account ? [account.id] : null), [account]);
  const laneContent = (
    <ReviewLane
      accountIds={accountIds}
      scopeName={account?.name ?? t('All accounts')}
      isAutomaticOpen={!!location.state?.showAutomatic}
      onClose={isWide ? undefined : close}
    />
  );
  return (
    <AccountsWealthContext.Provider value={wealth}>
      <ReviewLaneStateContext value={lane}>
        <ReviewPairProvider>
          <PageFrame width="columns">
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                minHeight: 0,
                position: 'relative',
              }}
            >
              {hasList && <AccountList wealth={wealth} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Outlet />
              </View>
              {isWide && (
                <View
                  style={{
                    width: isExtraWide ? 560 : 440,
                    flexShrink: 0,
                    minHeight: 0,
                    // Clear of the title bar over the page's top (36px).
                    padding: '44px 20px 0 8px',
                  }}
                >
                  {laneContent}
                </View>
              )}
              {!isWide && isOpen && (
                <ReviewDrawer onClose={close}>{laneContent}</ReviewDrawer>
              )}
            </View>
          </PageFrame>
        </ReviewPairProvider>
      </ReviewLaneStateContext>
    </AccountsWealthContext.Provider>
  );
}
