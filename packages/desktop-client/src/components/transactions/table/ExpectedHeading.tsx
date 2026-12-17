import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { radius, spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { formatSignedAmount } from '#util/formatSignedAmount';
import { changeColor } from '#util/moneyColor';

import type { expectedSummary } from './expectedSummary';

type ExpectedHeadingProps = {
  summary: ReturnType<typeof expectedSummary>;
  height: number;
  isOpen: boolean;
  onToggle: () => void;
};

/** The scheduled payments ahead, as one line that opens to show them. */
export function ExpectedHeading({
  summary: { count, missed, due, total },
  height,
  isOpen,
  onToggle,
}: ExpectedHeadingProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();

  return (
    <View style={{ height, justifyContent: 'center' }}>
      <Button
        variant="bare"
        aria-expanded={isOpen}
        data-testid="expected-heading"
        onPress={onToggle}
        style={{
          height: height - spacing.xs,
          whiteSpace: 'nowrap',
          justifyContent: 'flex-start',
          gap: spacing.sm,
          padding: `0 ${spacing.md}px`,
          border: `1px dashed ${theme.tableBorder}`,
          borderRadius: radius.sm,
          fontSize: 13,
          color: theme.pageTextSubdued,
        }}
      >
        <span style={{ fontWeight: 600, color: theme.pageText }}>
          <Trans>Expected</Trans>
        </span>
        <span style={{ flexShrink: 0 }}>
          {isNarrowWidth
            ? count
            : count === 1
              ? t('1 scheduled')
              : t('{{count}} scheduled', { count })}
        </span>
        {missed > 0 && (
          <span style={{ ...styles.ellipsisText, color: theme.errorText }}>
            {t('! {{count}} missed', { count: missed })}
          </span>
        )}
        {due > 0 && (
          <span style={{ ...styles.ellipsisText, color: theme.warningText }}>
            {t('{{count}} due', { count: due })}
          </span>
        )}
        <span style={{ textDecoration: 'underline', color: theme.pageText }}>
          {isOpen ? t('Hide') : t('Show')}
        </span>
        <PrivacyFilter>
          <FinancialText
            style={{ marginLeft: 'auto', color: changeColor(total) }}
          >
            {formatSignedAmount(total)}
          </FinancialText>
        </PrivacyFilter>
      </Button>
    </View>
  );
}
