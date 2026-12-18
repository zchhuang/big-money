import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { Query } from '@actual-app/core/shared/query';
import type { RuleConditionEntity } from '@actual-app/core/types/models';

import { Search } from '#components/common/Search';
import { FilterButton } from '#components/filters/FiltersMenu';
import { useMoneyOwed } from '#money-owed/useMoneyOwed';

import { AccountFilter } from './AccountFilter';
import { AmountFilter } from './AmountFilter';
import { CategoryFilter } from './CategoryFilter';
import { CheckButton } from './CheckButton';
import type { Check } from './checks';
import { DateFilter } from './DateFilter';
import { isBlank, splitConditions } from './quickConditions';
import type { QuickField } from './quickConditions';
import { useCheckCounts } from './useCheckCounts';

/** What an account page is filtered by, besides its accounts. */
export type PageFilters = {
  filterConditions: RuleConditionEntity[];
  filterConditionsOp: 'and' | 'or';
  check: Check | null;
  search: string;
};

type FilterBarProps = {
  view: string | undefined;
  accountName: string;
  filters: PageFilters;
  /** What the page lists, whatever check is on. */
  uncheckedQuery: Query | null;
  suggestedIds: readonly string[];
  /** The page's transactions without one of its filters. */
  getQueryWithout: (condition?: RuleConditionEntity) => Promise<Query>;
  onSearch: (search: string) => void;
  onCheck: (check: Check | null) => void;
  onApplyFilter: (filter: RuleConditionEntity) => void;
  onUpdateFilter: (
    filter: RuleConditionEntity,
    newFilter: RuleConditionEntity,
  ) => void;
  onDeleteFilter: (filter: RuleConditionEntity) => void;
};

/** The filters most used as buttons, then every other, then the search. */
export function FilterBar({
  view,
  accountName,
  filters,
  uncheckedQuery,
  suggestedIds,
  getQueryWithout,
  onSearch,
  onCheck,
  onApplyFilter,
  onUpdateFilter,
  onDeleteFilter,
}: FilterBarProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { filterConditions, filterConditionsOp, check, search } = filters;
  const { quick } = splitConditions(filterConditions, filterConditionsOp);
  const { outstanding: owedIds } = useMoneyOwed();
  const counts = useCheckCounts(uncheckedQuery, suggestedIds, owedIds);

  function change(field: QuickField, next: RuleConditionEntity | null) {
    const current = quick[field];
    if (!next || isBlank(next)) {
      if (current) onDeleteFilter(current);
    } else if (current) {
      onUpdateFilter(current, next);
    } else {
      onApplyFilter(next);
    }
  }
  function renderCheck(
    name: Check,
    label: string,
  ): ReturnType<typeof CheckButton> {
    return (
      <CheckButton
        label={label}
        count={counts?.[name]}
        isOn={check === name}
        onPress={() => onCheck(check === name ? null : name)}
      />
    );
  }

  const checks = (
    <>
      {renderCheck('category', t('Needs category'))}
      {renderCheck('review', t('To review'))}
      {renderCheck('owed', t('Owed to me'))}
    </>
  );
  const buttons = (
    <>
      <AccountFilter view={view} name={accountName} filters={filters} />
      <DateFilter
        condition={quick.date}
        onChange={next => change('date', next)}
      />
      <CategoryFilter
        condition={quick.category}
        onChange={next => change('category', next)}
        getOthers={() => getQueryWithout(quick.category)}
      />
      <AmountFilter
        condition={quick.amount}
        onChange={next => change('amount', next)}
      />
    </>
  );
  const more = (
    <FilterButton
      label={t('More filters')}
      onApply={onApplyFilter as ComponentProps<typeof FilterButton>['onApply']}
    />
  );

  if (isNarrowWidth) {
    return (
      <View role="group" aria-label={t('Filters')} data-testid="filter-bar">
        <View style={{ padding: `${spacing.xs}px ${spacing.lg}px 0` }}>
          <Search
            placeholder={t('Search payee, note or amount')}
            value={search}
            onChange={onSearch}
            width="100%"
            height={styles.mobileMinHeight}
            style={{ borderColor: theme.tableBorder }}
          />
        </View>
        <View
          style={{
            flexDirection: 'row',
            gap: spacing.sm,
            overflowX: 'auto',
            padding: `${spacing.md}px ${spacing.lg}px 0`,
            scrollbarWidth: 'none',
          }}
        >
          {checks}
          {buttons}
          <View style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>{more}</View>
        </View>
      </View>
    );
  }

  return (
    <View
      role="group"
      aria-label={t('Filters')}
      data-testid="filter-bar"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: spacing.sm,
        marginTop: spacing.md,
      }}
    >
      {buttons}
      {checks}
      {more}
      <Search
        placeholder={t('Search')}
        value={search}
        onChange={onSearch}
        height={30}
        style={{
          flex: '1 1 100px',
          maxWidth: 360,
          marginLeft: 'auto',
          borderColor: theme.tableBorder,
        }}
      />
    </View>
  );
}
