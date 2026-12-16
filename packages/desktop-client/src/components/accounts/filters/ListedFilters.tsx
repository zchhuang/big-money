import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type {
  RuleConditionEntity,
  TransactionFilterEntity,
} from '@actual-app/core/types/models';

import { ConditionsOpMenu } from '#components/filters/ConditionsOpMenu';
import { FilterExpression } from '#components/filters/FilterExpression';
import { SavedFilterMenuButton } from '#components/filters/SavedFilterMenuButton';
import type { SavedFilter } from '#components/filters/SavedFilterMenuButton';

import { splitConditions } from './quickConditions';

type ListedFiltersProps = {
  conditions: RuleConditionEntity[];
  conditionsOp: 'and' | 'or';
  onUpdateFilter: (
    filter: RuleConditionEntity,
    newFilter: RuleConditionEntity,
  ) => void;
  onDeleteFilter: (filter: RuleConditionEntity) => void;
  onClearFilters: () => void;
  onReloadSavedFilter: (savedFilter: SavedFilter, value?: string) => void;
  filterId?: SavedFilter;
  savedFilters: TransactionFilterEntity[];
  onConditionsOpChange: (value: 'and' | 'or') => void;
  onClearAll: () => void;
};

/**
 * The line under the buttons while anything is filtered: filters without a
 * button, whether all or any must match, the saved filter, and a way out.
 */
export function ListedFilters({
  conditions,
  conditionsOp,
  onUpdateFilter,
  onDeleteFilter,
  onClearFilters,
  onReloadSavedFilter,
  filterId,
  savedFilters,
  onConditionsOpChange,
  onClearAll,
}: ListedFiltersProps) {
  const { isNarrowWidth } = useResponsive();
  const { listed } = splitConditions(conditions, conditionsOp);
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-start',
        columnGap: spacing.sm,
      }}
    >
      <Button
        variant="bare"
        style={{
          marginTop: isNarrowWidth ? 0 : 10,
          marginLeft: isNarrowWidth ? -5 : 0,
        }}
        onPress={onClearAll}
      >
        <span style={{ textDecoration: 'underline' }}>
          <Trans>Clear all filters</Trans>
        </span>
      </Button>
      {conditions.length > 1 && (
        <ConditionsOpMenu
          conditions={conditions}
          conditionsOp={conditionsOp}
          onChange={onConditionsOpChange}
        />
      )}
      {listed.map((filter, index) => (
        <FilterExpression
          key={index}
          customName={filter.customName}
          field={filter.field}
          op={filter.op}
          value={filter.value}
          options={filter.options}
          onChange={newFilter => onUpdateFilter(filter, newFilter)}
          onDelete={() => onDeleteFilter(filter)}
        />
      ))}
      <SavedFilterMenuButton
        conditions={conditions}
        conditionsOp={conditionsOp}
        filterId={filterId}
        onClearFilters={onClearFilters}
        onReloadSavedFilter={onReloadSavedFilter}
        savedFilters={savedFilters}
      />
    </View>
  );
}
