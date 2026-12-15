import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { PortfolioAccountSummary } from '@actual-app/core/types/models';

import { WealthPanel } from '#components/wealth/WealthPanel';

import { Amount } from './Amount';
import { FactRow } from './FactRow';
import { notCheckedReason } from './portfolioFigures';
import type { MoneyFormat } from './usePortfolioMoney';

type AddsUpPanelProps = {
  account: PortfolioAccountSummary;
  money: MoneyFormat;
};

/** What is held, added up, against the broker's own total for the account. */
export function AddsUpPanel({ account, money }: AddsUpPanelProps) {
  const { t } = useTranslation();
  const { reconciliation, total, unknownValues } = account;
  const isChecked = reconciliation.status !== 'not-checked';
  const isReconciled = reconciliation.status === 'reconciled';
  const difference = isChecked ? BigInt(reconciliation.difference.minor) : 0n;

  return (
    <WealthPanel title={t('Does it add up?')}>
      <dl style={{ display: 'grid', gap: 8, margin: 0 }}>
        <FactRow label={t('Holdings and cash')}>
          <Amount
            sum={{
              value: total && BigInt(total.minor),
              // Not read yet is unknown too, with no holding to count.
              missing: total === null ? 1 : unknownValues,
            }}
            money={money}
          />
        </FactRow>
        {isChecked && (
          <>
            <FactRow label={t("Broker's own total")}>
              <Amount
                sum={{
                  value: BigInt(reconciliation.brokerTotal.minor),
                  missing: 0,
                }}
                money={money}
              />
            </FactRow>
            <FactRow
              label={
                isReconciled
                  ? t('Adds up')
                  : difference === 0n
                    ? t('A holding differs')
                    : difference < 0n
                      ? `! ${t('Short of the broker')}`
                      : `! ${t('Over the broker')}`
              }
              color={isReconciled ? theme.numberPositive : theme.warningText}
            >
              <Amount
                sum={{
                  value: difference < 0n ? -difference : difference,
                  missing: 0,
                }}
                money={money}
              />
            </FactRow>
          </>
        )}
      </dl>
      <View style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {isReconciled
          ? t('Within a cent per holding, on the same read.')
          : isChecked
            ? reconciliation.holdingBreaks > 0
              ? t(
                  "{{count}} holdings are worth something else in the broker's own figures.",
                  {
                    count: reconciliation.holdingBreaks,
                    defaultValue_one:
                      "{{count}} holding is worth something else in the broker's own figures.",
                  },
                )
              : t(
                  'The broker counts something it did not send as a holding, or a price here is older than its own.',
                )
            : (notCheckedReason(t, account) ?? t('not checked'))}
      </View>
    </WealthPanel>
  );
}
