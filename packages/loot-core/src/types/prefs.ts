import type { ChangePeriod } from '#shared/wealth/wealthModel';

import type { DiscoverScheduleEntity } from './models';

export type FeatureFlag =
  | 'newSidebarUI'
  | 'goalTemplatesEnabled'
  | 'goalTemplatesUIEnabled'
  | 'actionTemplating'
  | 'formulaMode'
  | 'currency'
  | 'balanceForecastReport'
  | 'customThemes'
  | 'budgetAnalysisReport'
  | 'sankeyReport'
  | 'mobileCalculator'
  | 'monteCarloReport';

/**
 * Cross-device preferences. These sync across devices when they are changed.
 */
export type SyncedPrefs = Partial<
  Record<
    | 'budgetType'
    | 'upcomingScheduledTransactionLength'
    | 'firstDayOfWeekIdx'
    | 'dateFormat'
    | 'numberFormat'
    | 'hideFraction'
    | 'isPrivacyEnabled'
    | 'currencySymbolPosition'
    | 'currencySpaceBetweenAmountAndSymbol'
    | 'defaultCurrencyCode'
    | `show-account-${string}-net-worth-chart`
    | `side-nav.show-balance-history-${string}`
    // @deprecated: superseded by `transaction-table-columns-${string}`; only
    // read as a fallback for budgets that never used the column manager
    | `show-balances-${string}`
    | `show-extra-balances-${string}`
    // @deprecated: superseded by `transaction-table-columns-${string}`; only
    // read as a fallback for budgets that never used the column manager
    | `hide-cleared-${string}`
    | `hide-reconciled-${string}`
    | 'transaction-table-columns'
    | `transaction-table-columns-${string}`
    | `show-group-${string}`
    | 'sidebar-menu-items'
    | 'sidebar-start-page'
    | 'sync-transfer-date'
    // Number of minutes between automatic bank syncs. '0' (or unset) disables
    // automatic syncing.
    | 'bank-sync-interval'
    // Where an account kept by hand goes on the wealth page (a WealthClass).
    | `wealth-class-${string}`
    // What was paid for property kept by hand, and when (JSON, cents).
    | `property-purchase-${string}`
    // Orders dragged into, each a JSON array of ids.
    | 'accounts-type-order'
    | 'portfolio-account-order'
    | 'portfolio-holding-order'
    | 'portfolio-kind-order'
    // Big Money: budget setup (L064), see #shared/outside-month.
    | 'budget-outside-month-groups'
    | 'budget-sorted-spending'
    | 'budget-dismissed-spending'
    // TODO: pull from src/components/modals/ImportTransactions.js
    | `parse-date-${string}-${'csv' | 'qif'}`
    | `import-reimport-deleted-${string}`
    | `csv-mappings-${string}`
    | `csv-delimiter-${string}`
    | `csv-skip-start-lines-${string}`
    | `csv-skip-end-lines-${string}`
    | `csv-in-out-mode-${string}`
    | `csv-out-value-${string}`
    | `csv-has-header-${string}`
    | `custom-sync-mappings-${string}`
    // Big Money: the bank balance an account was last compared with (JSON).
    | `bank-balance-${string}`
    // Big Money: the revision of a transfer match this budget linked.
    | `transfer-link-${string}`
    | `sync-import-pending-${string}`
    | `sync-reimport-deleted-${string}`
    | `sync-import-notes-${string}`
    | `sync-import-transactions-${string}`
    | `sync-update-dates-${string}`
    | `ofx-fallback-missing-payee-${string}`
    | `ofx-swap-payee-memo-${string}`
    | `qif-swap-payee-memo-${string}`
    | `camt-swap-payee-memo-${string}`
    | `flip-amount-${string}-${'csv' | 'qif'}`
    | `flags.${FeatureFlag}`
    | `learn-categories`
    // Big Money: 'false' keeps payees' names as the bank wrote them.
    | 'tidy-bank-names'
    // Big Money: what was tidied in one go, as JSON (TidiedRun).
    | `tidied-payees:${string}`
    // Big Money: 'true' categorizes what bank sync brings in, unasked.
    | 'auto-categorize'
    // Big Money: what one such run categorized, as JSON (AutomaticRun).
    | `auto-categorized:${string}`
    // Big Money: 'true' while the AI's name for a payee is dismissed.
    | `dismissed-payee-name:${string}`
    | `show-hidden-tags`
    | 'dismissed-schedule-candidates'
    // Big Money: 'true' while a recurring suggestion is dismissed.
    | `dismissed-schedule:${string}`,
    string
  >
>;

/**
 * Preferences that are stored in the `metadata.json` file along with the
 * core database.
 */
export type MetadataPrefs = Partial<{
  budgetName: string;
  id: string;
  lastUploaded: string;
  cloudFileId: string;
  groupId: string;
  encryptKeyId: string;
  lastSyncedTimestamp: string;
  resetClock: boolean;
  lastScheduleRun: string;
  // Big Money: what this device's last scan for recurring payments found.
  scheduleDetection: { day: string; suggestions: DiscoverScheduleEntity[] };
  userId: string; // TODO: delete this (unused)
  // The Big Money account that owns this local copy. Budgets tagged for
  // another account are left out of the list and refuse to open.
  accountUserId: string;
}>;

/**
 * Local preferences applicable to a single device. Stored in local storage.
 */
export type LocalPrefs = Partial<{
  'ui.showClosedAccounts': boolean;
  'accounts.showExpected': boolean;
  'sidebar.accountsOpenState': Record<string, boolean>;
  'expand-splits': boolean;
  'budget.collapsed': string[];
  'budget.summaryCollapsed': boolean;
  'budget.showHiddenCategories': boolean;
  'budget.startMonth': string;
  'flags.updateNotificationShownForVersion': string;
  'tour.introSeen': boolean;
  'schedules.showCompleted': boolean;
  'schedules.view': 'list' | 'calendar';
  reportsViewLegend: boolean;
  reportsViewSummary: boolean;
  reportsViewLabel: boolean;
  sidebarWidth: number;
  'wealth.changePeriod': ChangePeriod;
  'mobile.showSpentColumn': boolean;
  'mobile.bankSyncProvidersCollapsed': boolean;
  /**
   * Timestamp (epoch ms) of the last automatic bank sync attempted by this
   * device. Tracked locally so a failing account can't cause repeated
   * back-to-back sync attempts.
   */
  'bankSync.lastAutomaticRun': number;
}>;

export type Theme = 'light' | 'dark' | 'auto' | 'midnight' | string;
export type DarkTheme = 'dark' | 'midnight';

// GlobalPrefs are the parsed global-store.json values
export type GlobalPrefs = Partial<{
  floatingSidebar: boolean;
  maxMonths: number;
  categoryExpandedState: number;
  keyId?: string;
  language: string;
  theme: Theme;
  preferredDarkTheme: DarkTheme;
  plugins: boolean;
  pluginThemes: Record<
    string,
    {
      id: string;
      displayName: string;
      description?: string;
      baseTheme?: 'light' | 'dark' | 'midnight';
      colors: Record<string, string>;
    }
  >; // Complete plugin theme metadata
  installedCustomLightTheme?: string; // JSON of InstalledTheme for light custom theme (also used as single custom theme in non-auto mode)
  installedCustomDarkTheme?: string; // JSON of InstalledTheme for auto-mode dark custom theme
  customCssOverride?: string; // User-pasted CSS override applied on top of any theme. Empty string or undefined means no override.
  documentDir: string; // Electron only
  serverSelfSignedCert: string; // Electron only
  syncServerConfig?: {
    // Electron only
    autoStart?: boolean;
    port?: number;
  };
  notifyWhenUpdateIsAvailable: boolean;
  lastSeenNewsDate: string; // YYYY-MM-DD of the newest news entry the user has seen on this device
  showNewsFeed: boolean; // Whether in-app notifications (bell, Notifications page, release toast) are shown.
}>;

// GlobalPrefsJson represents what's saved in the global-store.json file
export type GlobalPrefsJson = Partial<{
  'user-id'?: string;
  // The signed-in Big Money account; set at log-in, cleared at log-out.
  'account-user-id'?: string;
  'user-key'?: string;
  'encrypt-keys'?: string;
  lastBudget?: string;
  readOnly?: string;
  'server-url'?: string;
  /** Left by Actual's old server choice and local mode; no longer read. */
  'did-bootstrap'?: boolean;
  'user-token'?: string;
  'floating-sidebar'?: string; // "true" or "false"
  'max-months'?: string; // e.g. "2" or "3"
  'category-expanded-state'?: string; // "0" or "1" or "2"
  'document-dir'?: GlobalPrefs['documentDir'];
  'encrypt-key'?: string;
  language?: GlobalPrefs['language'];
  theme?: GlobalPrefs['theme'];
  'preferred-dark-theme'?: GlobalPrefs['preferredDarkTheme'];
  'installed-custom-theme'?: GlobalPrefs['installedCustomLightTheme'];
  'installed-custom-dark-theme'?: GlobalPrefs['installedCustomDarkTheme'];
  'custom-css-override'?: GlobalPrefs['customCssOverride'];
  plugins?: string; // "true" or "false"
  'plugin-theme'?: string; // JSON string of complete plugin theme (current selected plugin theme)
  'server-self-signed-cert'?: GlobalPrefs['serverSelfSignedCert'];
  syncServerConfig?: GlobalPrefs['syncServerConfig'];
  notifyWhenUpdateIsAvailable?: GlobalPrefs['notifyWhenUpdateIsAvailable'];
  lastSeenNewsDate?: GlobalPrefs['lastSeenNewsDate'];
  showNewsFeed?: GlobalPrefs['showNewsFeed'];
}>;

export type AuthMethods = 'password' | 'openid';

export type ServerPrefs = Partial<{
  'flags.plugins': 'true' | 'false';
}>;
