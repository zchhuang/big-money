import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';

type AccountsHeadingProps = { to: string; label: string; figure: ReactNode };

/** The name and total of several accounts, which opens their transactions. */
export function AccountsHeading({ to, label, figure }: AccountsHeadingProps) {
  const { t } = useTranslation();
  return (
    <h2 style={{ margin: `${spacing.sm}px 0 0`, fontSize: 16 }}>
      <Link
        to={to}
        aria-label={t('View {{name}} transactions', { name: label })}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.md,
          minHeight: styles.mobileMinHeight,
          padding: `0 ${spacing.lg}px`,
          fontWeight: 600,
          color: theme.pageText,
          textDecoration: 'none',
        }}
      >
        <span>{label}</span>
        <span
          style={{
            display: 'flex',
            // How many are unknown goes left of the total.
            flexDirection: 'row-reverse',
            alignItems: 'baseline',
            gap: spacing.sm,
          }}
        >
          {figure}
        </span>
      </Link>
    </h2>
  );
}
