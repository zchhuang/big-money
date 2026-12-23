import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgLibrary,
  SvgPiggyBank,
  SvgReports,
  SvgUserGroup,
  SvgWallet,
} from '@actual-app/components/icons/v1';
import {
  SvgHelp,
  SvgKey,
  SvgNotesPaperText,
  SvgSearchAlternate,
} from '@actual-app/components/icons/v2';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { css } from '@emotion/css';
import { Command } from 'cmdk';

import { APP_NAME } from '#appName';
import { areReportsShown } from '#components/reports/areReportsShown';
import { useAccounts } from '#hooks/useAccounts';
import { useCategories } from '#hooks/useCategories';
import { useDashboardPages } from '#hooks/useDashboardPages';
import { useModalState } from '#hooks/useModalState';
import { useNavigate } from '#hooks/useNavigate';
import { usePayees } from '#hooks/usePayees';
import { useReports } from '#hooks/useReports';
import { pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';
import type { Binding, SheetFields, SheetNames } from '#spreadsheet';
import {
  accountBalance,
  offBudgetAccountBalance,
  onBudgetAccountBalance,
} from '#spreadsheet/bindings';

import { useAppSearch } from './appSearch/AppSearchProvider';
import { matchSearch } from './appSearch/matchSearch';
import { SearchRow } from './appSearch/SearchRow';
import { getTransactionsTarget } from './appSearch/transactionsTarget';
import { useSearchDestinations } from './appSearch/useSearchDestinations';
import type { SearchDestination } from './appSearch/useSearchDestinations';
import { useServerURL } from './ServerContext';
import { CellValue, CellValueText } from './spreadsheet/CellValue';
import { useTour } from './tour/TourProvider';

type SearchableItem = {
  id: string;
  name: string;
  /** Other words that find the item. */
  keywords?: string[];
  Icon: SearchDestination['Icon'];
  /** Shown at the end of the row, such as a balance. */
  detail?: ReactNode;
  onSelect: () => void;
};

type SearchSection = {
  key: string;
  heading: string;
  items: SearchableItem[];
  /** Only found by typing: the list before that stays short. */
  isOnlyFound?: boolean;
};

/** A common word can be in hundreds of payee names. */
const MAX_FOUND_PER_SECTION = 8;

function BalanceDetail<
  SheetName extends SheetNames,
  FieldName extends SheetFields<SheetName>,
>({ binding }: { binding: Binding<SheetName, FieldName> }) {
  return (
    <CellValue binding={binding} type="financial">
      {props => (
        <CellValueText
          {...props}
          style={{ ...styles.tnum, whiteSpace: 'nowrap' }}
        />
      )}
    </CellValue>
  );
}

/** App search: opens pages, settings, accounts, categories and payees. */
export function CommandBar() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { modalStack } = useModalState();
  const { startTour } = useTour();
  const { isOpen, text, setText, openSearch, closeSearch } = useAppSearch();

  const { pages, views, settings } = useSearchDestinations();
  // Market data is on the server.
  const serverURL = useServerURL();
  const { data: accounts = [] } = useAccounts();
  const { data: payees = [] } = usePayees();
  const { data: { list: categories } = { list: [] } } = useCategories();
  const { data: customReports = [] } = useReports();
  const { data: dashboardPages = [] } = useDashboardPages();

  const hasModal = modalStack.length > 0;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        // Do not open over a dialog
        if (!hasModal && !isOpen) openSearch();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [hasModal, isOpen, openSearch]);

  const open = (path: string, state?: object) => {
    closeSearch();
    void navigate(path, { state });
  };
  const openTransactions = (
    search: Parameters<typeof getTransactionsTarget>[0],
  ) => {
    const { path, state } = getTransactionsTarget(search, isNarrowWidth);
    open(path, state);
  };
  const toItem = (destination: SearchDestination): SearchableItem => ({
    ...destination,
    onSelect: () => open(destination.path),
  });

  const closedAccounts = accounts.filter(account => account.closed);
  const sections: SearchSection[] = [
    {
      key: 'pages',
      heading: t('Pages'),
      items: pages.map(toItem),
    },
    {
      key: 'views',
      heading: t('Views'),
      items: views.map(toItem),
      isOnlyFound: true,
    },
    {
      key: 'accounts',
      heading: t('Accounts'),
      items: [
        {
          id: 'onbudget',
          name: t('On Budget'),
          detail: (
            <BalanceDetail<'account', 'onbudget-accounts-balance'>
              binding={onBudgetAccountBalance()}
            />
          ),
          Icon: SvgLibrary,
          onSelect: () => open('/accounts/onbudget'),
        },
        {
          id: 'offbudget',
          name: t('Off Budget'),
          detail: (
            <BalanceDetail<'account', 'offbudget-accounts-balance'>
              binding={offBudgetAccountBalance()}
            />
          ),
          Icon: SvgLibrary,
          onSelect: () => open('/accounts/offbudget'),
        },
        ...accounts
          .filter(account => !account.closed)
          .map(account => ({
            id: account.id,
            name: account.name,
            detail: (
              <BalanceDetail<'account', 'balance'>
                binding={accountBalance(account.id)}
              />
            ),
            Icon: SvgPiggyBank,
            onSelect: () => open(`/accounts/${account.id}`),
          })),
      ],
    },
    {
      key: 'closed-accounts',
      heading: t('Closed accounts'),
      items: closedAccounts.map(account => ({
        id: account.id,
        name: account.name,
        Icon: SvgPiggyBank,
        onSelect: () => open(`/accounts/${account.id}`),
      })),
      isOnlyFound: true,
    },
    {
      key: 'categories',
      heading: t('Categories'),
      items: categories.map(category => ({
        id: category.id,
        name: category.name,
        Icon: SvgWallet,
        detail: t('Transactions'),
        onSelect: () => openTransactions({ category: category.id }),
      })),
      isOnlyFound: true,
    },
    {
      key: 'payees',
      heading: t('Payees'),
      // A transfer payee stands for an account, which is listed above.
      items: payees
        .filter(payee => !payee.transfer_acct)
        .map(payee => ({
          id: payee.id,
          name: payee.name,
          Icon: SvgUserGroup,
          detail: t('Transactions'),
          onSelect: () => openTransactions({ payee: payee.id }),
        })),
      isOnlyFound: true,
    },
    {
      key: 'settings',
      heading: t('Settings'),
      items: settings.map(toItem),
      isOnlyFound: true,
    },
    ...(areReportsShown
      ? [
          {
            key: 'reports',
            heading: t('Reports'),
            items: dashboardPages.map(({ id, name }) => ({
              id,
              name,
              Icon: SvgReports,
              onSelect: () => open(`/reports/${id}`),
            })),
          },
          {
            key: 'reports-custom',
            heading: t('Custom Reports'),
            items: customReports.map(({ id, name }) => ({
              id,
              name,
              Icon: SvgNotesPaperText,
              onSelect: () => open(`/reports/custom/${id}`),
            })),
          },
        ]
      : []),
    {
      key: 'help',
      heading: t('Help'),
      items: [
        ...(isNarrowWidth
          ? []
          : [
              {
                id: 'start-tour',
                name: t('Take a tour of {{appName}}', { appName: APP_NAME }),
                Icon: SvgHelp,
                onSelect: () => {
                  closeSearch();
                  startTour();
                },
              },
              {
                id: 'keyboard-shortcuts',
                name: t('Keyboard shortcuts'),
                keywords: [t('hotkeys')],
                Icon: SvgKey,
                onSelect: () => {
                  closeSearch();
                  dispatch(
                    pushModal({ modal: { name: 'keyboard-shortcuts' } }),
                  );
                },
              },
            ]),
      ],
    },
  ];

  const typed = text.trim();
  const shownSections = (
    typed
      ? sections
          .map(section => ({
            ...section,
            matches: matchSearch(section.items, typed).slice(
              0,
              MAX_FOUND_PER_SECTION,
            ),
          }))
          // The best match is first, so Enter opens it.
          .sort(
            (a, b) =>
              (a.matches[0]?.score ?? Infinity) -
              (b.matches[0]?.score ?? Infinity),
          )
      : sections
          .filter(section => !section.isOnlyFound)
          .map(section => ({
            ...section,
            matches: section.items.map(item => ({ item, keyword: null })),
          }))
  ).filter(section => section.matches.length > 0);

  return (
    <Command.Dialog
      vimBindings
      open={isOpen}
      onOpenChange={isOpen => (isOpen ? openSearch() : closeSearch())}
      label={t('Search the app')}
      aria-label={t('Search the app')}
      shouldFilter={false}
      className={css({
        position: 'fixed',
        top: isNarrowWidth ? 'max(12px, env(safe-area-inset-top))' : '18%',
        left: '50%',
        transform: 'translateX(-50%)',
        width: isNarrowWidth ? 'calc(100% - 24px)' : '90%',
        maxWidth: 600,
        backgroundColor: theme.modalBackground,
        border: `1px solid ${theme.modalBorder}`,
        color: theme.pageText,
        borderRadius: 6,
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.1)',
        overflow: 'hidden',
        zIndex: 3001,
      })}
    >
      <Command.Input
        autoFocus
        placeholder={t('Search pages, settings, accounts, payees…')}
        value={text}
        onValueChange={setText}
        className={css({
          width: '100%',
          padding: '12px 16px',
          fontSize: 16,
          border: 'none',
          borderBottom: `1px solid ${theme.tableBorderSeparator}`,
          backgroundColor: 'transparent',
          color: theme.pageText,
          outline: 'none',
          '&::placeholder': {
            color: theme.pageTextSubdued,
          },
        })}
      />
      <Command.List
        className={css({
          // Above a phone's keyboard
          maxHeight: isNarrowWidth ? '45dvh' : 'min(440px, 60vh)',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          scrollPaddingBlock: 8,
          padding: '8px 0',
        })}
      >
        {shownSections.map(section => (
          <Command.Group
            key={section.key}
            heading={section.heading}
            className={css({
              padding: '0 8px',
              '& [cmdk-group-heading]': {
                padding: '8px 12px 4px',
                fontSize: 12,
                fontWeight: 500,
                color: theme.pageTextSubdued,
              },
            })}
          >
            {section.matches.map(({ item, keyword }) => (
              <SearchRow
                key={item.id}
                value={`${section.key}:${item.id}`}
                name={item.name}
                keyword={keyword}
                Icon={item.Icon}
                detail={item.detail}
                onSelect={item.onSelect}
              />
            ))}
          </Command.Group>
        ))}

        {typed && shownSections.length === 0 && (
          <View
            role="status"
            style={{ padding: '8px 20px', color: theme.pageTextSubdued }}
          >
            <Trans>Nothing in the app has that name.</Trans>
          </View>
        )}
        {typed && (
          <View style={{ padding: '0 8px' }}>
            <SearchRow
              value="transactions"
              name={t('Search transactions for "{{text}}"', { text: typed })}
              Icon={SvgSearchAlternate}
              onSelect={() => openTransactions({ text: typed })}
            />
            {serverURL && (
              <SearchRow
                value="securities"
                name={t('Look up "{{text}}" in stocks, ETFs and funds', {
                  text: typed,
                })}
                Icon={
                  pages.find(page => page.id === 'portfolio')?.Icon ??
                  SvgSearchAlternate
                }
                onSelect={() =>
                  open(`/portfolio?${new URLSearchParams({ q: typed })}`)
                }
              />
            )}
          </View>
        )}
      </Command.List>
    </Command.Dialog>
  );
}
