import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

import { ALL_ACCOUNTS_ID } from './allAccountsId';

const tabClass = css({
  flex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: styles.mobileMinHeight,
  fontSize: 15,
  color: theme.pageTextSubdued,
  textDecoration: 'none',
  '&[aria-current="page"]': {
    color: theme.pageText,
    fontWeight: 600,
    boxShadow: `inset 0 -2px 0 ${theme.brand}`,
  },
});

/** The two sides of Accounts on a phone: what they hold, and what moved. */
export function AccountsTabs() {
  const { t } = useTranslation();
  const isList = useLocation().pathname === '/accounts';
  const tabs = [
    { to: '/accounts', label: t('Accounts'), isCurrent: isList },
    {
      to: `/accounts/${ALL_ACCOUNTS_ID}`,
      label: t('Transactions'),
      isCurrent: !isList,
    },
  ];
  return (
    <nav
      aria-label={t('Accounts views')}
      style={{
        display: 'flex',
        flexShrink: 0,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      {tabs.map(({ to, label, isCurrent }) => (
        <Link
          key={to}
          to={to}
          aria-current={isCurrent ? 'page' : undefined}
          className={tabClass}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
