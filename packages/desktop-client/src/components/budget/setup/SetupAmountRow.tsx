import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';

import { RangeStrip } from './RangeStrip';
import type { SetupCategory } from './setupModel';
import { SetupReason } from './SetupReason';

type SetupAmountRowProps = {
  category: SetupCategory;
  amount: number;
  isOpen: boolean;
  onOpen: () => void;
  onChange: (amount: number) => void;
  /** The details, when they go under the row. */
  children?: ReactNode;
};

/** One category: why that much, its months on a strip, and the amount. */
export function SetupAmountRow({
  category,
  amount,
  isOpen,
  onOpen,
  onChange,
  children,
}: SetupAmountRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const { name } = category;
  return (
    <li
      style={{
        borderTop: `1px solid ${theme.tableBorder}`,
        backgroundColor: isOpen ? theme.tableRowBackgroundHover : undefined,
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isNarrowWidth
            ? 'minmax(0, 1fr) 96px'
            : 'minmax(0, 1fr) 150px 104px',
          alignItems: 'center',
          gap: 12,
          minHeight: 56,
          padding: isNarrowWidth ? '6px 10px' : '6px 14px',
        }}
      >
        <Button
          variant="bare"
          aria-expanded={isOpen}
          onPress={onOpen}
          style={{
            flexDirection: 'column',
            alignItems: 'flex-start',
            minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
            padding: 0,
            textAlign: 'left',
            whiteSpace: 'normal',
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 500 }}>{name}</span>
          <span
            style={{
              fontSize: 12,
              lineHeight: 1.4,
              color: theme.pageTextSubdued,
            }}
          >
            <SetupReason category={category} />
          </span>
        </Button>
        {!isNarrowWidth && <RangeStrip category={category} />}
        <PrivacyFilter>
          <Input
            // A changed suggestion replaces what the field shows.
            key={amount}
            aria-label={t('Amount for {{name}}', { name })}
            inputMode="decimal"
            defaultValue={format.forEdit(amount)}
            onFocus={event => event.currentTarget.select()}
            onEnter={(_, event) => event.currentTarget.blur()}
            onEscape={(_, event) => {
              event.currentTarget.value = format.forEdit(amount);
              event.currentTarget.blur();
            }}
            onUpdate={text => {
              if (text === format.forEdit(amount)) return;
              onChange(Math.max(0, format.fromEdit(text, 0) ?? 0));
            }}
            style={{
              ...styles.tnum,
              width: '100%',
              minWidth: 0,
              minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
              padding: '6px 8px',
              textAlign: 'right',
              // Under 16px a phone zooms in on the field.
              fontSize: isNarrowWidth ? 16 : 14,
              fontWeight: 500,
            }}
          />
        </PrivacyFilter>
      </div>
      {children && <div style={{ padding: '4px 10px 16px' }}>{children}</div>}
    </li>
  );
}
