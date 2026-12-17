import type { ReactNode } from 'react';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { SuggestedGroup } from '@actual-app/core/shared/suggested-budget/models';

import { amountOf, isIncluded, plannedFor } from './draft';
import type { Draft } from './draft';
import { SuggestionRow } from './SuggestionRow';
import { WholeAmount } from './WholeAmount';

type SuggestionGroupProps = {
  group: SuggestedGroup;
  draft: Draft;
  onEdit: (id: string, edit: Draft[string]) => void;
  openId: string | null;
  onOpen: (id: string) => void;
  /** Details to put under the open row. */
  details?: ReactNode;
};

export function SuggestionGroup({
  group: { name, categories },
  draft,
  onEdit,
  openId,
  onOpen,
  details,
}: SuggestionGroupProps) {
  return (
    <View
      role="region"
      aria-label={name}
      style={{
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          padding: '12px 22px 8px 16px',
        }}
      >
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{name}</h3>
        <span style={{ color: theme.pageTextSubdued }}>
          <WholeAmount
            value={categories.reduce(
              (total, category) => total + plannedFor(category, draft),
              0,
            )}
          />
        </span>
      </View>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {categories.map(category => (
          <SuggestionRow
            key={category.id}
            category={category}
            amount={amountOf(category, draft)}
            isIncluded={isIncluded(category, draft)}
            isOpen={category.id === openId}
            onOpen={() => onOpen(category.id)}
            onInclude={value => onEdit(category.id, { isIncluded: value })}
            // Typing an amount is choosing it.
            onChange={amount =>
              onEdit(category.id, { amount, isIncluded: true })
            }
          >
            {category.id === openId && details}
          </SuggestionRow>
        ))}
      </ul>
    </View>
  );
}
