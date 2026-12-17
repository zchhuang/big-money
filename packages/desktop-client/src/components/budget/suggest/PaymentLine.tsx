import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

import { WholeAmount } from './WholeAmount';

type PaymentLineProps = { name: string; date: string; amount: number };

/** One payment: to whom, when, and how much. */
export function PaymentLine({ name, date, amount }: PaymentLineProps) {
  const locale = useLocale();
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        {name}{' '}
        <span style={{ color: theme.pageTextSubdued }}>
          {monthUtils.format(date, 'MMM d', locale)}
        </span>
      </span>
      <WholeAmount value={0 - amount} />
    </View>
  );
}
