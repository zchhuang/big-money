import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

import { useReviewAttention } from '#components/review/useReviewAttention';

import { ALL_ACCOUNTS_ID } from './allAccountsId';
import { TO_REVIEW_PATH } from './toReviewPath';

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

/**
 * The sides of Accounts on a phone: what they hold, what moved, and what
 * waits for review, with its count.
 */
export function AccountsTabs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const isList = pathname === '/accounts';
  const isReview = pathname === TO_REVIEW_PATH;
  const review = useReviewAttention();
  const tabs = [
    { to: '/accounts', label: t('Accounts'), isCurrent: isList },
    {
      to: `/accounts/${ALL_ACCOUNTS_ID}`,
      label: t('Transactions'),
      isCurrent: !isList && !isReview,
    },
    {
      to: TO_REVIEW_PATH,
      label: t('To review'),
      count: review.count,
      countLabel: review.label,
      isCurrent: isReview,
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
      {tabs.map(({ to, label, count, countLabel, isCurrent }) => (
        <Link
          key={to}
          to={to}
          aria-current={isCurrent ? 'page' : undefined}
          className={tabClass}
        >
          {label}
          {!!count && (
            <span
              style={{
                ...styles.tnum,
                marginLeft: 6,
                color: theme.warningText,
              }}
            >
              <span aria-hidden="true">{count}</span>
              <span style={styles.visuallyHidden}>{countLabel}</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
