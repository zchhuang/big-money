import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { Route, Routes, useHref, useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as undo from '@actual-app/core/platform/client/undo';

import { getLatestAppVersion, sync } from '#app/appSlice';
import { APP_NAME } from '#appName';
import { ProtectedRoute } from '#auth/ProtectedRoute';
import { Permissions } from '#auth/types';
import { useAutomaticBankSync } from '#hooks/useAutomaticBankSync';
import { useBudgetAlerts } from '#hooks/useBudgetAlerts';
import { useGlobalPref } from '#hooks/useGlobalPref';
import { useLocalPref } from '#hooks/useLocalPref';
import { useMetaThemeColor } from '#hooks/useMetaThemeColor';
import { useNavigate } from '#hooks/useNavigate';
import { useNewsNotification } from '#hooks/useNewsNotification';
import { ScrollProvider } from '#hooks/useScrollListener';
import { useTidyPayeeNames } from '#hooks/useTidyPayeeNames';
import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch, useSelector } from '#redux';

import { AccountsLayout } from './accounts/list/AccountsLayout';
import { UserAccessPage } from './admin/UserAccess/UserAccessPage';
import { UserDirectoryPage } from './admin/UserDirectory/UserDirectoryPage';
import { AlertsPage } from './alerts/AlertsPage';
import { AppNavigation } from './AppNavigation';
import { AppLinkListener } from './appSearch/AppLinkListener';
import { AppSearchProvider } from './appSearch/AppSearchProvider';
import { AddToBudgetProvider } from './banksync/AddToBudgetProvider';
import { ConnectionsRedirect } from './banksync/ConnectionsRedirect';
import { BankSyncStatus } from './BankSyncStatus';
import { BudgetCheckPage } from './budget/check/BudgetCheckPage';
import { OneOffsPage } from './budget/one-offs/OneOffsPage';
import { BudgetOverTimePage } from './budget/overTime/BudgetOverTimePage';
import { BudgetSetupPage } from './budget/setup/BudgetSetupPage';
import { SuggestedBudgetPage } from './budget/suggest/SuggestedBudgetPage';
import { BudgetTablePage } from './budget/yearGrid/BudgetTablePage';
import { CommandBar } from './CommandBar';
import { ContextMenu } from './ContextMenu';
import { EnableBankingCallback } from './EnableBankingCallback';
import { EquityPage } from './equity/EquityPage';
import { FeatureErrorFallback } from './FeatureErrorFallback';
import { Find } from './find/Find';
import { GlobalKeys } from './GlobalKeys';
import { ToReviewPage } from './mobile/accounts/ToReviewPage';
import { MobileDashboardNavTabs } from './mobile/MobileDashboardNavTabs';
import { MobileNavTabs } from './mobile/MobileNavTabs';
import { MorePage } from './mobile/MorePage';
import { TransactionEdit } from './mobile/transactions/TransactionEdit';
import { MoneyOwedPage } from './money-owed/MoneyOwedPage';
import { NotificationsPage } from './news/NotificationsPage';
import { Notifications } from './Notifications';
import { MobilePageHeaderProvider, MobilePageHeaderSlot } from './Page';
import { AccountPage } from './portfolio/AccountPage';
import { HoldingPage } from './portfolio/HoldingPage';
import { PortfolioPage } from './portfolio/PortfolioPage';
import { Reports } from './reports';
import { NarrowAlternate, WideComponent } from './responsive';
import { ReviewRedirect } from './review/ReviewRedirect';
import { useMultiuserEnabled } from './ServerContext';
import {
  AdvancedSettings,
  CategorySettings,
  ExperimentalSettings,
  GeneralSettings,
  Settings,
  SettingsIndex,
} from './settings';
import { FloatableSidebar } from './sidebar';
import { SidebarMenuRoute } from './sidebar/SidebarMenuRoute';
import { StartPageRedirect } from './StartPageRedirect';
import { ManageTagsPage } from './tags/ManageTagsPage';
import { Titlebar } from './Titlebar';
import { Tour } from './tour/Tour';
import { TourAutoOffer } from './tour/TourAutoOffer';
import { TourProvider } from './tour/TourProvider';
import { WealthPage } from './wealth/WealthPage';

function NarrowNotSupported({
  redirectTo = '/budget',
  children,
}: {
  redirectTo?: string;
  children: ReactElement;
}) {
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  useEffect(() => {
    if (isNarrowWidth) {
      void navigate(redirectTo);
    }
  }, [isNarrowWidth, navigate, redirectTo]);
  return isNarrowWidth ? null : children;
}

function WideNotSupported({
  children,
  redirectTo = '/budget',
}: {
  redirectTo?: string;
  children: ReactElement;
}) {
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  useEffect(() => {
    if (!isNarrowWidth) {
      void navigate(redirectTo);
    }
  }, [isNarrowWidth, navigate, redirectTo]);
  return isNarrowWidth ? children : null;
}

function RouterBehaviors() {
  const location = useLocation();
  const href = useHref(location);
  useEffect(() => {
    undo.setUndoState('url', href);
  }, [href]);

  return null;
}

export function FinancesApp() {
  const { isNarrowWidth } = useResponsive();
  useMetaThemeColor(theme.mobileViewTheme);

  const location = useLocation();
  const dispatch = useDispatch();
  const { t } = useTranslation();

  const versionInfo = useSelector(state => state.app.versionInfo);
  const [notifyWhenUpdateIsAvailable] = useGlobalPref(
    'notifyWhenUpdateIsAvailable',
  );
  const [lastUsedVersion, setLastUsedVersion] = useLocalPref(
    'flags.updateNotificationShownForVersion',
  );

  const multiuserEnabled = useMultiuserEnabled();

  // Brings Plaid data into the budget on the chosen interval.
  useAutomaticBankSync();
  useBudgetAlerts();
  useNewsNotification();

  const [hasSynced, setHasSynced] = useState(false);
  useTidyPayeeNames({ isUpToDate: hasSynced });

  const init = useEffectEvent(() => {
    // Wait a little bit to make sure the sync button will get the
    // sync start event. This can be improved later.
    setTimeout(async () => {
      const { error } = await dispatch(sync()).unwrap();
      if (!error) setHasSynced(true);
    }, 100);

    async function run() {
      await global.Actual.waitForUpdateReadyForDownload(); // This will only resolve when an update is ready
      dispatch(
        addNotification({
          notification: {
            type: 'message',
            title: t('A new version of {{appName}} is available!', {
              appName: APP_NAME,
            }),
            message: t(
              'Click the button below to reload and apply the update.',
            ),
            sticky: true,
            id: 'update-reload-notification',
            button: {
              title: t('Update now'),
              action: async () => {
                await global.Actual.applyAppUpdate();
              },
            },
          },
        }),
      );
    }

    void run();
  });

  useEffect(() => init(), []);

  useEffect(() => {
    void dispatch(getLatestAppVersion());
  }, [dispatch]);

  useEffect(() => {
    if (notifyWhenUpdateIsAvailable && versionInfo) {
      if (
        versionInfo.isOutdated &&
        lastUsedVersion !== versionInfo.latestVersion
      ) {
        dispatch(
          addNotification({
            notification: {
              type: 'message',
              title: t('A new version of {{appName}} is available!', {
                appName: APP_NAME,
              }),
              message:
                (import.meta.env.REACT_APP_IS_PIKAPODS ?? '').toLowerCase() ===
                'true'
                  ? t(
                      'A new version of {{appName}} is available! Update your server to use the new release.',
                      { appName: APP_NAME },
                    )
                  : t(
                      'Version {{latestVersion}} of {{appName}} was recently released.',
                      {
                        appName: APP_NAME,
                        latestVersion: versionInfo.latestVersion,
                      },
                    ),
              sticky: true,
              id: 'update-notification',
              button: {
                title: t('Open changelog'),
                action: () => {
                  window.open('https://github.com/zchhuang/big-money/releases');
                },
              },
              onClose: () => {
                setLastUsedVersion(versionInfo.latestVersion);
              },
            },
          }),
        );
      }
    }
  }, [
    dispatch,
    lastUsedVersion,
    notifyWhenUpdateIsAvailable,
    setLastUsedVersion,
    t,
    versionInfo,
  ]);

  const scrollableRef = useRef<HTMLDivElement>(null);

  return (
    <AddToBudgetProvider>
      <TourProvider>
        <AppSearchProvider>
          <View style={{ height: '100%' }}>
            <AppNavigation />
            <RouterBehaviors />
            <GlobalKeys />
            <CommandBar />
            <AppLinkListener />
            <Find contentRef={scrollableRef} />
            <ContextMenu />
            <TourAutoOffer />
            <Tour />
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: theme.pageBackground,
                flex: 1,
              }}
            >
              <FloatableSidebar />

              <View
                style={{
                  color: theme.pageText,
                  backgroundColor: theme.pageBackground,
                  flex: 1,
                  overflow: 'hidden',
                  width: '100%',
                }}
              >
                <ScrollProvider
                  isDisabled={!isNarrowWidth}
                  scrollableRef={scrollableRef}
                >
                  <MobilePageHeaderProvider>
                    <View
                      ref={scrollableRef}
                      style={{
                        flex: 1,
                        overflow: 'auto',
                        paddingBottom: isNarrowWidth
                          ? 'env(safe-area-inset-bottom)'
                          : 0,
                        position: 'relative',
                      }}
                    >
                      <Titlebar
                        style={{
                          WebkitAppRegion: 'drag',
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          right: 0,
                          zIndex: 1000,
                        }}
                      />
                      <Notifications />
                      <BankSyncStatus />
                      {isNarrowWidth && <MobilePageHeaderSlot />}

                      <Routes>
                        <Route path="/" element={<StartPageRedirect />} />
                        <Route path="/more" element={<MorePage />} />

                        <Route path="/reports/*" element={<Reports />} />

                        <Route
                          path="/wealth"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <WealthPage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/wealth/made-of"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <WealthPage view="made-of" />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/wealth/moved"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <WealthPage view="moved" />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/budget"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <BudgetOverTimePage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/budget/suggest"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <SuggestedBudgetPage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/budget/setup"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <BudgetSetupPage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/budget/one-offs"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <OneOffsPage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/budget/table"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <BudgetTablePage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/budget/check"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <BudgetCheckPage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/budget/classic"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <NarrowAlternate name="Budget" />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/review"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <ReviewRedirect />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/owed"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <MoneyOwedPage />
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/schedules"
                          element={
                            <SidebarMenuRoute
                              id="schedules"
                              title={t('Expected payments')}
                              width="lists"
                            >
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <NarrowAlternate name="Schedules" />
                              </ErrorBoundary>
                            </SidebarMenuRoute>
                          }
                        />
                        <Route
                          path="/schedules/:id"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <WideNotSupported>
                                <NarrowAlternate name="ScheduleEdit" />
                              </WideNotSupported>
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/payees/:id"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <WideNotSupported redirectTo="/settings/payees">
                                <NarrowAlternate name="PayeeEdit" />
                              </WideNotSupported>
                            </ErrorBoundary>
                          }
                        />
                        <Route
                          path="/rules/:id"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <WideNotSupported redirectTo="/settings/rules">
                                <NarrowAlternate name="RuleEdit" />
                              </WideNotSupported>
                            </ErrorBoundary>
                          }
                        />
                        {/* Bank Sync became Connections; old links still land. */}
                        <Route
                          path="/bank-sync/*"
                          element={<ConnectionsRedirect to="/connections" />}
                        />
                        <Route
                          path="/payees"
                          element={
                            <SidebarMenuRoute id="payees">
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <NarrowAlternate name="Payees" />
                              </ErrorBoundary>
                            </SidebarMenuRoute>
                          }
                        />
                        <Route
                          path="/tags"
                          element={
                            <SidebarMenuRoute id="tags">
                              <ManageTagsPage />
                            </SidebarMenuRoute>
                          }
                        />
                        <Route
                          path="/rules"
                          element={
                            <SidebarMenuRoute id="rules">
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <NarrowAlternate name="Rules" />
                              </ErrorBoundary>
                            </SidebarMenuRoute>
                          }
                        />
                        <Route
                          path="/connections"
                          element={
                            <SidebarMenuRoute id="connections">
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <View style={{ flexShrink: 0, paddingTop: 10 }}>
                                  <NarrowAlternate name="Connections" />
                                </View>
                              </ErrorBoundary>
                            </SidebarMenuRoute>
                          }
                        />
                        <Route
                          path="/notifications"
                          element={<NotificationsPage />}
                        />
                        {/* The server's alert routes are /alerts. */}
                        <Route path="/inbox" element={<AlertsPage />} />
                        <Route path="/portfolio" element={<PortfolioPage />} />
                        <Route
                          path="/portfolio/accounts/:accountId"
                          element={<AccountPage />}
                        />
                        <Route
                          path="/portfolio/holdings/:holdingId"
                          element={<HoldingPage />}
                        />
                        <Route path="/settings" element={<Settings />}>
                          <Route index element={<SettingsIndex />} />
                          <Route path="general" element={<GeneralSettings />} />
                          <Route
                            path="categories"
                            element={<CategorySettings />}
                          />
                          <Route
                            path="schedules"
                            element={
                              <SidebarMenuRoute id="schedules" isInSettings>
                                <ErrorBoundary
                                  FallbackComponent={FeatureErrorFallback}
                                  resetKeys={[location.pathname]}
                                >
                                  <NarrowAlternate name="Schedules" />
                                </ErrorBoundary>
                              </SidebarMenuRoute>
                            }
                          />
                          <Route
                            path="payees"
                            element={
                              <SidebarMenuRoute id="payees" isInSettings>
                                <ErrorBoundary
                                  FallbackComponent={FeatureErrorFallback}
                                  resetKeys={[location.pathname]}
                                >
                                  <NarrowAlternate name="Payees" />
                                </ErrorBoundary>
                              </SidebarMenuRoute>
                            }
                          />
                          <Route
                            path="tags"
                            element={
                              <SidebarMenuRoute id="tags" isInSettings>
                                <ManageTagsPage />
                              </SidebarMenuRoute>
                            }
                          />
                          <Route
                            path="rules"
                            element={
                              <SidebarMenuRoute id="rules" isInSettings>
                                <ErrorBoundary
                                  FallbackComponent={FeatureErrorFallback}
                                  resetKeys={[location.pathname]}
                                >
                                  <NarrowAlternate name="Rules" />
                                </ErrorBoundary>
                              </SidebarMenuRoute>
                            }
                          />
                          <Route
                            path="connections"
                            element={
                              <SidebarMenuRoute id="connections" isInSettings>
                                <ErrorBoundary
                                  FallbackComponent={FeatureErrorFallback}
                                  resetKeys={[location.pathname]}
                                >
                                  <NarrowAlternate name="Connections" />
                                </ErrorBoundary>
                              </SidebarMenuRoute>
                            }
                          />
                          <Route
                            path="bank-sync"
                            element={
                              <ConnectionsRedirect to="/settings/connections" />
                            }
                          />
                          <Route
                            path="advanced"
                            element={<AdvancedSettings />}
                          />
                          <Route
                            path="experimental"
                            element={<ExperimentalSettings />}
                          />
                        </Route>

                        <Route
                          path="/gocardless/link"
                          element={
                            <NarrowNotSupported>
                              <WideComponent name="GoCardlessLink" />
                            </NarrowNotSupported>
                          }
                        />

                        <Route
                          path="/enablebanking/auth_callback"
                          element={<EnableBankingCallback />}
                        />

                        <Route element={<AccountsLayout />}>
                          <Route
                            path="/accounts"
                            element={
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <NarrowAlternate
                                  // App search starts the page again.
                                  key={location.state?.searchKey}
                                  name="Accounts"
                                />
                              </ErrorBoundary>
                            }
                          />

                          <Route
                            path="/accounts/to-review"
                            element={
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <ToReviewPage />
                              </ErrorBoundary>
                            }
                          />

                          <Route
                            path="/accounts/equity"
                            element={
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <EquityPage />
                              </ErrorBoundary>
                            }
                          />

                          <Route
                            path="/accounts/:id"
                            element={
                              <ErrorBoundary
                                FallbackComponent={FeatureErrorFallback}
                                resetKeys={[location.pathname]}
                              >
                                <NarrowAlternate
                                  key={location.state?.searchKey}
                                  name="Account"
                                />
                              </ErrorBoundary>
                            }
                          />
                        </Route>

                        <Route
                          path="/transactions/:transactionId"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <WideNotSupported>
                                <TransactionEdit />
                              </WideNotSupported>
                            </ErrorBoundary>
                          }
                        />

                        <Route
                          path="/categories/:id"
                          element={
                            <ErrorBoundary
                              FallbackComponent={FeatureErrorFallback}
                              resetKeys={[location.pathname]}
                            >
                              <NarrowAlternate name="Category" />
                            </ErrorBoundary>
                          }
                        />
                        {multiuserEnabled && (
                          <Route
                            path="/user-directory"
                            element={
                              <ProtectedRoute
                                permission={Permissions.ADMINISTRATOR}
                                element={<UserDirectoryPage />}
                              />
                            }
                          />
                        )}
                        {multiuserEnabled && (
                          <Route
                            path="/user-access"
                            element={
                              <ProtectedRoute
                                permission={Permissions.ADMINISTRATOR}
                                validateOwner
                                element={<UserAccessPage />}
                              />
                            }
                          />
                        )}
                        {/* redirect all other traffic to the start page */}
                        <Route path="/*" element={<StartPageRedirect />} />
                      </Routes>
                    </View>

                    <Routes>
                      <Route path="/more" element={<MobileNavTabs />} />
                      <Route path="/wealth/*" element={<MobileNavTabs />} />
                      <Route path="/budget" element={<MobileNavTabs />} />
                      <Route path="/budget/table" element={<MobileNavTabs />} />
                      <Route
                        path="/budget/classic"
                        element={<MobileNavTabs />}
                      />
                      <Route path="/budget/check" element={<MobileNavTabs />} />
                      <Route path="/accounts" element={<MobileNavTabs />} />
                      <Route path="/accounts/:id" element={<MobileNavTabs />} />
                      <Route path="/settings/*" element={<MobileNavTabs />} />
                      <Route
                        path="/notifications"
                        element={<MobileNavTabs />}
                      />
                      <Route path="/reports" element={<MobileNavTabs />} />
                      <Route
                        path="/reports/:dashboardId"
                        element={<MobileDashboardNavTabs />}
                      />
                      <Route path="/schedules" element={<MobileNavTabs />} />
                      <Route path="/review" element={<MobileNavTabs />} />
                      <Route path="/owed" element={<MobileNavTabs />} />
                      <Route path="/portfolio/*" element={<MobileNavTabs />} />
                      <Route path="*" element={null} />
                    </Routes>
                  </MobilePageHeaderProvider>
                </ScrollProvider>
              </View>
            </View>
          </View>
        </AppSearchProvider>
      </TourProvider>
    </AddToBudgetProvider>
  );
}
