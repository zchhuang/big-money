import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  SortItem,
  SpendingKind,
} from '@actual-app/core/shared/suggested-budget/models';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';
import { useLocale } from '#hooks/useLocale';

import { SortChoices } from './SortChoices';
import { getSortOptions } from './sortOptions';
import { SortReasonText } from './SortReasonText';

type SortItemRowProps = {
  item: SortItem;
  categoryName: string;
  value: SpendingKind | undefined;
  onChange: (kind: SpendingKind) => void;
};

/** One payment to sort: what, where, when, why it is asked, and the answers. */
export function SortItemRow({
  item,
  categoryName,
  value,
  onChange,
}: SortItemRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const payee = item.payeeName || t('No payee');
  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: isNarrowWidth
          ? 'minmax(0, 1fr)'
          : 'minmax(0, 1fr) auto',
        alignItems: 'center',
        gap: '8px 16px',
        padding: '10px 14px',
        borderTop: `1px solid ${theme.tableBorder}`,
      }}
    >
      <View style={{ minWidth: 0 }}>
        <span>
          <span style={{ fontWeight: 500 }}>{payee}</span>{' '}
          <span style={{ marginLeft: 6, fontWeight: 500 }}>
            <WholeAmount value={item.amount} />
          </span>
        </span>
        <span
          style={{
            marginTop: 2,
            fontSize: 12,
            lineHeight: 1.4,
            color: theme.pageTextSubdued,
          }}
        >
          {categoryName} · {monthUtils.format(item.date, 'MMM yyyy', locale)} ·{' '}
          <SortReasonText reason={item.reason} category={categoryName} />
        </span>
      </View>
      <SortChoices
        label={t('What {{payee}} is', { payee })}
        options={getSortOptions(item.suggested)}
        suggested={item.suggested}
        value={value}
        onChange={onChange}
      />
    </li>
  );
}
