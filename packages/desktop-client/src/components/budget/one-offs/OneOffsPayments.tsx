import { Trans } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { OneOffsTally } from '@actual-app/core/shared/one-offs';

import { OneOffPaymentRow } from './OneOffPaymentRow';

/** The payments the tally is made of, the newest first. */
export function OneOffsPayments({ tally }: { tally: OneOffsTally }) {
  const names = new Map(tally.categories.map(({ id, name }) => [id, name]));
  return (
    <View
      role="region"
      aria-labelledby="one-offs-payments"
      style={{
        padding: '12px 16px 4px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <h3
        id="one-offs-payments"
        style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 600 }}
      >
        <Trans count={tally.payments.length}>
          {{ count: tally.payments.length }} payments
        </Trans>
      </h3>
      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          // More side by side on a wide window, a name beside its amount.
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fill, minmax(min(100%, 420px), 1fr))',
          columnGap: 32,
        }}
      >
        {tally.payments.map(payment => (
          <OneOffPaymentRow
            key={payment.id}
            payment={payment}
            categoryName={names.get(payment.category) ?? ''}
          />
        ))}
      </ul>
    </View>
  );
}
