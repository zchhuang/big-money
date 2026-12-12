import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { AccountEntity } from '@actual-app/core/types/models';
import { format as formatDate } from 'date-fns';

import { PrivacyFilter } from '#components/PrivacyFilter';
import { describeBankBalanceCheck } from '#financial/bankBalanceCheck';
import type { BankBalanceTone } from '#financial/bankBalanceCheck';
import { useBankBalanceCheck } from '#financial/useBankBalanceCheck';
import { useDateFormat } from '#hooks/useDateFormat';
import { useFormat } from '#hooks/useFormat';

const toneColor: Record<BankBalanceTone, string> = {
  ok: theme.noticeText,
  attention: theme.warningText,
  quiet: theme.pageTextSubdued,
};

type BankBalanceCheckProps = {
  accountId: AccountEntity['id'];
  /** Adds a cleared transaction of this amount to the account. */
  onAdjust: (amount: number) => void | Promise<void>;
};

/**
 * The account against the bank balance from its last bank sync. Shows only
 * for an account a bank account is mapped to.
 */
export function BankBalanceCheck({
  accountId,
  onAdjust,
}: BankBalanceCheckProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const dateFormat = useDateFormat() || 'MM/dd/yyyy';
  const { isNarrowWidth } = useResponsive();
  const check = useBankBalanceCheck(accountId);
  const [isAdjusting, setIsAdjusting] = useState(false);
  if (!check) return null;

  const described = describeBankBalanceCheck(t, check, {
    amount: value => format(value, 'financial'),
    date: iso => formatDate(new Date(iso), dateFormat),
  });
  const { adjustment } = described;

  async function adjust(amount: number) {
    setIsAdjusting(true);
    try {
      await onAdjust(amount);
    } finally {
      setIsAdjusting(false);
    }
  }

  return (
    <View
      role="status"
      aria-label={t('Balance check against the bank')}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '4px 12px',
        padding: '8px 12px',
        borderRadius: 6,
        border: `1px solid ${theme.tableBorder}`,
        backgroundColor: theme.tableBackground,
      }}
    >
      <View style={{ flex: '1 1 260px', gap: 2, minWidth: 0 }}>
        <Text
          style={{
            ...styles.tnum,
            fontFamily: 'var(--font-family-figure)',
            fontSize: 12,
            color: toneColor[described.tone],
          }}
        >
          <PrivacyFilter>{described.status}</PrivacyFilter>
        </Text>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <PrivacyFilter>{described.detail}</PrivacyFilter>
        </Text>
        {described.openingNote && (
          <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {described.openingNote}
          </Text>
        )}
      </View>
      {adjustment !== null && (
        <Button
          size={isNarrowWidth ? 'extra-large' : undefined}
          isDisabled={isAdjusting}
          onPress={() => void adjust(adjustment)}
          aria-label={t('Add an adjustment of {{amount}}', {
            amount: format(adjustment, 'financial'),
          })}
        >
          <Trans>Add an adjustment</Trans>
        </Button>
      )}
    </View>
  );
}
