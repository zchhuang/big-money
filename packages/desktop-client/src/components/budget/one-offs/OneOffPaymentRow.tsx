import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';
import type { OneOffPayment } from '@actual-app/core/shared/one-offs';

import { Amount } from '#components/budget/overTime/Amount';
import { useLocale } from '#hooks/useLocale';

type OneOffPaymentRowProps = {
  payment: OneOffPayment;
  categoryName: string;
};

/** One payment of the tally: what it was, when, and where it is kept. */
export function OneOffPaymentRow({
  payment,
  categoryName,
}: OneOffPaymentRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const { date, payee, notes, amount, kind, isSortedOnly } = payment;
  const facts = [
    monthUtils.format(date, 'MMM d', locale),
    kind === 'moved' ? t('Moved') : t('Spent'),
    isSortedOnly
      ? t('{{category}}, sorted as not usual', { category: categoryName })
      : categoryName,
  ];
  return (
    <li
      style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 12,
        padding: isNarrowWidth ? '10px 0' : '8px 0',
        borderTop: `1px solid ${theme.tableBorder}`,
      }}
    >
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontWeight: 500 }}>
          {payee || notes || t('No payee')}
        </span>
        <span
          style={{
            display: 'block',
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          {facts.join(' · ')}
        </span>
      </span>
      <span style={{ fontWeight: 500, flexShrink: 0 }}>
        {amount > 0 && '+'}
        <Amount value={amount} />
      </span>
    </li>
  );
}
