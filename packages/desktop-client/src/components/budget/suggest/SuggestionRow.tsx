import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { CategorySuggestion } from '@actual-app/core/shared/suggested-budget/models';

import { Checkbox } from '#components/forms';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';

import { SuggestionReason } from './SuggestionReason';
import { WholeAmount } from './WholeAmount';

type SuggestionRowProps = {
  category: CategorySuggestion;
  amount: number;
  isIncluded: boolean;
  onInclude: (isIncluded: boolean) => void;
  onChange: (amount: number) => void;
};

/** One category: whether to budget it, why that much, and how much. */
export function SuggestionRow({
  category,
  amount,
  isIncluded,
  onInclude,
  onChange,
}: SuggestionRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const { name, budgeted } = category;
  const touch = isNarrowWidth ? styles.mobileMinHeight : 32;

  return (
    <li
      style={{
        display: 'grid',
        gridTemplateColumns: `${touch}px minmax(0, 1fr) ${isNarrowWidth ? 96 : 104}px`,
        alignItems: 'center',
        gap: 10,
        minHeight: 56,
        padding: '6px 14px 6px 6px',
        borderTop: `1px solid ${theme.tableBorder}`,
      }}
    >
      <label
        style={{
          display: 'grid',
          placeItems: 'center',
          minHeight: touch,
          cursor: 'pointer',
        }}
      >
        <Checkbox
          checked={isIncluded}
          aria-label={t('Budget {{name}}', { name })}
          onChange={event => onInclude(event.currentTarget.checked)}
          // Gold is for the one thing to press, not for each of these.
          style={{
            width: 18,
            height: 18,
            marginRight: 0,
            ':checked': {
              border: `1px solid ${theme.pageText}`,
              backgroundColor: theme.pageText,
              '::after': { backgroundColor: theme.tableBackground },
            },
          }}
        />
      </label>
      <View style={{ color: isIncluded ? undefined : theme.pageTextSubdued }}>
        <span style={{ fontWeight: 500 }}>{name}</span>
        <span
          style={{
            fontSize: 12,
            lineHeight: 1.4,
            color: theme.pageTextSubdued,
          }}
        >
          <SuggestionReason category={category} />
          {budgeted !== 0 && (
            <span style={{ color: theme.pageText }}>
              {'. '}
              {isIncluded ? (
                <Trans>
                  Replaces <WholeAmount value={budgeted} />
                </Trans>
              ) : (
                <Trans>
                  Already has <WholeAmount value={budgeted} />, which stays
                </Trans>
              )}
            </span>
          )}
        </span>
      </View>
      <PrivacyFilter isOnPhones>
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
            // Cents can be hidden, so untouched text is not a new amount.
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
            color: isIncluded ? undefined : theme.pageTextSubdued,
          }}
        />
      </PrivacyFilter>
    </li>
  );
}
