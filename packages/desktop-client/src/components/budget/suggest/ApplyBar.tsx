import { Trans, useTranslation } from 'react-i18next';

import { ButtonWithLoading } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

import { WholeAmount } from './WholeAmount';

type ApplyBarProps = {
  month: string;
  planned: number;
  count: number;
  error: string | null;
  isApplying: boolean;
  onApply: () => void;
};

/** The total, and the one press that puts it in the budget. */
export function ApplyBar({
  month,
  planned,
  count,
  error,
  isApplying,
  onApply,
}: ApplyBarProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  return (
    <View
      style={{
        position: 'sticky',
        bottom: 0,
        zIndex: 2,
        flexShrink: 0,
        flexDirection: isNarrowWidth ? 'column' : 'row',
        alignItems: isNarrowWidth ? 'stretch' : 'center',
        gap: isNarrowWidth ? 8 : 20,
        // Over the page's own sides, so rows do not show beside it.
        margin: isNarrowWidth ? '0 -10px' : undefined,
        padding: isNarrowWidth
          ? '10px 12px calc(10px + env(safe-area-inset-bottom))'
          : '11px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderWidth: isNarrowWidth ? '1px 0 0' : 1,
        borderRadius: isNarrowWidth ? 0 : 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <span>
        <span style={{ fontSize: 17, fontWeight: 600 }}>
          <WholeAmount value={planned} />
        </span>{' '}
        <span style={{ color: theme.pageTextSubdued }}>
          {t('for {{month}}', {
            month: monthUtils.format(month, 'MMMM yyyy', locale),
          })}
        </span>
      </span>
      {error && (
        <span role="alert" style={{ color: theme.errorText }}>
          {error}
        </span>
      )}
      <ButtonWithLoading
        variant="primary"
        isLoading={isApplying}
        isDisabled={count === 0}
        onPress={onApply}
        style={{
          marginLeft: isNarrowWidth ? undefined : 'auto',
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        }}
      >
        {count === 0 ? (
          <Trans>Nothing ticked</Trans>
        ) : count === 1 ? (
          <Trans>Budget one category</Trans>
        ) : (
          t('Budget {{count}} categories', { count })
        )}
      </ButtonWithLoading>
    </View>
  );
}
