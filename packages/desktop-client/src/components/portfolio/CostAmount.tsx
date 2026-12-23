import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { Tooltip } from '@actual-app/components/tooltip';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioQuantity } from '@actual-app/core/types/models';

import { FinancialText } from '#components/FinancialText';
import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { basisGapSentence } from './basisText';
import type { CostFrom, Sum } from './holdingRows';
import { formatQuantity } from './portfolioFigures';
import { Private } from './Private';
import type { MoneyFormat } from './usePortfolioMoney';

type CostAmountProps = {
  sum: Sum;
  costFrom: CostFrom;
  money: MoneyFormat;
  /** Every share held, when they are of one security: "for 60 of 210". */
  held?: PortfolioQuantity | null;
};

/**
 * A cost as it is known, and where it comes from (W5.3): marked when it was
 * calculated from the trades, the part known when only some shares' is, and
 * why it is unknown otherwise, on hover and to a screen reader.
 */
export function CostAmount({
  sum,
  costFrom,
  money,
  held = null,
}: CostAmountProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const dim = { color: theme.pageTextSubdued };
  const reason =
    costFrom.gap &&
    basisGapSentence(
      t,
      costFrom.gap,
      date => monthUtils.format(date, 'MMM d, yyyy', locale),
      date => monthUtils.format(date, 'MMMM yyyy', locale),
    );

  if (sum.value !== null) {
    if (costFrom.derived === 0) return <Amount sum={sum} money={money} />;
    const label = t('calculated from your trades');
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'baseline',
          whiteSpace: 'nowrap',
        }}
      >
        <Amount sum={sum} money={money} />
        <Tooltip content={label}>
          <span
            role="img"
            aria-label={label}
            style={{ ...dim, fontSize: 11, marginLeft: 4 }}
          >
            {t('calc.')}
          </span>
        </Tooltip>
      </span>
    );
  }

  const { partial } = costFrom;
  if (partial) {
    return (
      <Tooltip content={reason ?? ''}>
        <FinancialText
          style={{ whiteSpace: 'nowrap', ...dim }}
          aria-description={reason ?? undefined}
        >
          <Private>{money(partial.cost)}</Private>{' '}
          {partial.quantity && held
            ? t('for {{quantity}} of {{held}} shares', {
                quantity: formatQuantity(partial.quantity),
                held: formatQuantity(held),
              })
            : partial.quantity
              ? t('for {{quantity}} shares', {
                  quantity: formatQuantity(partial.quantity),
                })
              : t('for some shares')}
        </FinancialText>
      </Tooltip>
    );
  }
  if (sum.missing > 0 && reason) {
    return (
      <Tooltip content={reason}>
        <span aria-description={reason}>
          <Amount sum={sum} money={money} />
        </span>
      </Tooltip>
    );
  }
  return <Amount sum={sum} money={money} />;
}
