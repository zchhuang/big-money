import { useTranslation } from 'react-i18next';

import type { Query } from '@actual-app/core/shared/query';
import type { RuleConditionEntity } from '@actual-app/core/types/models';

import { ConditionText } from '#components/filters/ConditionText';
import { useCategories } from '#hooks/useCategories';

import { CategoryPickList } from './CategoryPickList';
import { FilterChip } from './FilterChip';

type CategoryFilterProps = {
  condition: RuleConditionEntity | undefined;
  onChange: (condition: RuleConditionEntity | null) => void;
  /** The page's transactions with its other filters, for the counts. */
  getOthers: () => Promise<Query>;
};

export function CategoryFilter({
  condition,
  onChange,
  getOthers,
}: CategoryFilterProps) {
  const { t } = useTranslation();
  const { data: categories } = useCategories();
  const pickedId = condition?.op === 'is' ? condition.value : undefined;
  const picked = categories?.list.find(({ id }) => id === pickedId);

  return (
    <FilterChip
      name={t('Category')}
      value={
        condition
          ? (picked?.name ?? <ConditionText condition={condition} />)
          : null
      }
      onClear={() => onChange(null)}
      editing={condition ?? { field: 'category', op: 'oneOf', value: [] }}
      onEdit={onChange}
    >
      {({ close, openEditor }) => (
        <CategoryPickList
          pickedId={picked?.id}
          getOthers={getOthers}
          onPick={id => {
            close();
            onChange({ field: 'category', op: 'is', value: id, type: 'id' });
          }}
          onMore={openEditor}
        />
      )}
    </FilterChip>
  );
}
