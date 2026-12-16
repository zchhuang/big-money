import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { Search } from '#components/common/Search';

import { NO_FILTERS } from './expectedRows';
import type { ScheduleFilters } from './expectedRows';
import { getScheduleKindLabel } from './scheduleKindLabel';

type ScheduleFilterBarProps = {
  filters: ScheduleFilters;
  onChange: (filters: ScheduleFilters) => void;
  /** The accounts schedules are paid from. */
  accounts: ReadonlyArray<{ id: string; name: string }>;
};

/** Kind, state, account and search; both views read the same ones. */
export function ScheduleFilterBar({
  filters,
  onChange,
  accounts,
}: ScheduleFilterBarProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const isFiltered =
    filters.kind != null || filters.state != null || filters.accountId != null;

  const chipStyle = (isOn: boolean) => ({
    flexShrink: 0,
    maxWidth: 220,
    minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
    border: `1px solid ${isOn ? theme.brand : theme.tableBorder}`,
    color: isOn ? theme.pageText : theme.pageTextSubdued,
  });

  return (
    <div
      role="search"
      aria-label={t('Filter schedules')}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
        flexShrink: 0,
        padding: isNarrowWidth ? '0 12px' : undefined,
      }}
    >
      <Select
        value={filters.kind}
        options={[
          [null, t('Any kind')],
          ['bill', getScheduleKindLabel(t, 'bill')],
          ['subscription', getScheduleKindLabel(t, 'subscription')],
          ['loan', getScheduleKindLabel(t, 'loan')],
          ['income', getScheduleKindLabel(t, 'income')],
          ['transfer', getScheduleKindLabel(t, 'transfer')],
          ['none', t('No kind set')],
        ]}
        onChange={kind => onChange({ ...filters, kind })}
        style={chipStyle(filters.kind != null)}
      />
      <Select
        value={filters.state}
        options={[
          [null, t('Any state')],
          ['overdue', t('Overdue')],
          ['soon', t('Due soon')],
          ['upcoming', t('Upcoming')],
          ['paid', t('Paid')],
          ['unmatched', t('No payment linked')],
        ]}
        onChange={state => onChange({ ...filters, state })}
        style={chipStyle(filters.state != null)}
      />
      <Select
        value={filters.accountId}
        options={[
          [null, t('Any account')],
          ...accounts.map(({ id, name }) => [id, name] as const),
        ]}
        onChange={accountId => onChange({ ...filters, accountId })}
        style={chipStyle(filters.accountId != null)}
      />
      {isFiltered && (
        <Button
          variant="bare"
          style={{
            minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
          }}
          onPress={() => onChange({ ...NO_FILTERS, search: filters.search })}
        >
          <Trans>Clear filters</Trans>
        </Button>
      )}
      <div
        style={{
          flex: isNarrowWidth ? '1 0 100%' : '0 1 280px',
          marginLeft: 'auto',
        }}
      >
        <Search
          placeholder={t('Search name, account or amount')}
          value={filters.search}
          onChange={search => onChange({ ...filters, search })}
          width="100%"
          height={isNarrowWidth ? styles.mobileMinHeight : undefined}
          style={{ borderColor: theme.formInputBorder }}
        />
      </div>
    </div>
  );
}
