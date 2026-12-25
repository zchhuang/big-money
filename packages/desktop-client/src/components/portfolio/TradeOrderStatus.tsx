import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { TradeOrder } from '@actual-app/core/types/models';

import { statusLabel } from './tradeOrderText';

/**
 * An order's status as the user set it, or a fill did; "likely expired"
 * beside a day or dated order still placed after its last session.
 */
export function TradeOrderStatus({
  order,
}: {
  order: Pick<TradeOrder, 'status' | 'isLikelyExpired'>;
}) {
  const { t } = useTranslation();
  return (
    <span>
      {statusLabel(t, order.status)}
      {order.isLikelyExpired && (
        <span style={{ color: theme.pageTextSubdued }}>
          {' · '}
          <span style={{ fontWeight: 600 }}>{t('likely expired')}</span>
        </span>
      )}
    </span>
  );
}
