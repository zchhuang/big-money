import type { ReactNode } from 'react';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { radius, spacing } from '@actual-app/components/tokens';

import { Link } from '#components/common/Link';

type AccountListLinkProps = {
  to: string;
  label: string;
  figure: ReactNode;
  testId?: string;
  isHeading?: boolean;
};

/** A row of the list that opens several accounts, with their total. */
export function AccountListLink({
  to,
  label,
  figure,
  testId,
  isHeading = false,
}: AccountListLinkProps) {
  return (
    <Link
      variant="internal"
      to={to}
      isExactPathMatch
      style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: spacing.sm,
        padding: `${spacing.xs + spacing.xxs}px ${spacing.sm}px`,
        borderRadius: radius.sm,
        fontSize: 13,
        fontWeight: isHeading ? 600 : 400,
        textDecoration: 'none',
        color: theme.sidebarItemText,
        ':hover': { backgroundColor: theme.sidebarItemBackgroundHover },
      }}
      activeStyle={{
        backgroundColor: theme.sidebarItemBackgroundSelected,
        color: theme.sidebarItemTextSelected,
        ':hover': { backgroundColor: theme.sidebarItemBackgroundSelected },
      }}
    >
      <Text style={styles.ellipsisText}>{label}</Text>
      <span
        data-testid={testId}
        style={{ ...styles.tnum, flexShrink: 0, textAlign: 'right' }}
      >
        {figure}
      </span>
    </Link>
  );
}
