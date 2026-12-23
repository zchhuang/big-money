import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Select } from '@actual-app/components/select';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { Search } from '#components/common/Search';
import { applyOrder, mergeOrder } from '#components/reorder/savedOrder';
import { useSavedOrder } from '#components/reorder/useSavedOrder';
import { WealthNotes } from '#components/wealth/WealthNotes';
import { useLocale } from '#hooks/useLocale';

import {
  groupRows,
  HOLDING_KINDS,
  holdingRows,
  kindOf,
  SORT_KEYS,
  sortRows,
  totalOf,
} from './holdingRows';
import type {
  Grouping,
  HoldingKind,
  PortfolioPosition,
  Sort,
  SortKey,
} from './holdingRows';
import { HoldingsList } from './HoldingsList';
import { HoldingsTable } from './HoldingsTable';
import { OptionTabs } from './OptionTabs';
import { kindLabel } from './portfolioFigures';
import { sortLabel } from './sortLabel';
import type { MoneyFormat, PortfolioCurrency } from './usePortfolioMoney';

type HoldingsSectionProps = {
  title: string;
  positions: readonly PortfolioPosition[];
  accounts: ReadonlyArray<{ accountId: string; name: string }>;
  currency: PortfolioCurrency;
  /** What each share is a share of. */
  whole: bigint | null;
  /** The day the day change is for. */
  day: string | null;
  money: MoneyFormat;
  /** Said first under the table. */
  note?: string;
};

/** Every holding, to search, filter, group and sort. */
export function HoldingsSection({
  title,
  positions,
  accounts,
  currency,
  whole,
  day,
  money,
  note,
}: HoldingsSectionProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const [search, setSearch] = useState('');
  const [accountId, setAccountId] = useState('');
  const [kind, setKind] = useState<HoldingKind | ''>('');
  const [grouping, setGrouping] = useState<Grouping>('combined');
  const [holdingOrder, setHoldingOrder] = useSavedOrder(
    'portfolio-holding-order',
  );
  const [kindOrder, setKindOrder] = useSavedOrder('portfolio-kind-order');
  const [, setAccountOrder] = useSavedOrder('portfolio-account-order');
  const hasOrder = holdingOrder.length > 0;
  // Null until one is chosen: the order they were dragged into, if any.
  const [chosenSort, setSort] = useState<Sort | null>(null);
  const sort: Sort = chosenSort ?? {
    key: hasOrder ? 'custom' : 'value',
    isDescending: true,
  };

  const names = new Map(accounts.map(entry => [entry.accountId, entry.name]));
  const everything = { search: '', accountId: null, kind: null };
  const all = holdingRows(positions, everything, grouping, day, currency);
  const rows = sortRows(
    holdingRows(
      positions,
      {
        search,
        accountId: accountId || null,
        kind: kind || null,
        cashLabel: t('Cash'),
      },
      grouping,
      day,
      currency,
    ),
    sort,
    holdingOrder,
  );
  const total = totalOf(rows);
  const groups = groupRows(
    rows,
    grouping,
    accounts.map(entry => entry.accountId),
    applyOrder(HOLDING_KINDS, entry => entry, kindOrder),
  ).map(group => ({
    ...group,
    label:
      grouping === 'combined'
        ? null
        : grouping === 'kind'
          ? kindLabel(
              t,
              HOLDING_KINDS.find(entry => entry === group.id) ?? 'other',
            )
          : (names.get(group.id) ?? ''),
  }));

  const kinds = HOLDING_KINDS.filter(entry =>
    positions.some(position => kindOf(position) === entry),
  );
  const groupings = [
    { value: 'combined' as const, label: t('Combined') },
    ...(accounts.length > 1
      ? [{ value: 'account' as const, label: t('By account') }]
      : []),
    { value: 'kind' as const, label: t('By type') },
  ];
  const changeKey = (key: SortKey) =>
    setSort({
      key,
      // Names read from A; everything else from the largest. The same
      // column again turns it round.
      isDescending: sort.key === key ? !sort.isDescending : key !== 'name',
    });

  /**
   * Keeps one group's rows in the order they were dragged into. The rest
   * stay as they are sorted now, also those a filter hides.
   */
  function reorderRows(keys: readonly string[]) {
    const orderKeys = new Map(rows.map(row => [row.key, row.orderKey]));
    const sorted = sortRows(all, sort, holdingOrder).map(row => row.orderKey);
    setHoldingOrder(
      mergeOrder(
        [...new Set(sorted)],
        keys.flatMap(key => orderKeys.get(key) ?? []),
      ),
    );
    setSort({ key: 'custom', isDescending: true });
  }
  const reorderGroups = grouping === 'kind' ? setKindOrder : setAccountOrder;

  const { splitSuspects, shorts, costShorts, firsts, span } = total;
  const unknownDay =
    total.day.missing -
    total.waiting -
    total.later.count -
    splitSuspects -
    firsts -
    span.count;
  // A holding with no cost has no gain either. One with a cost and no price
  // has no gain only, so the two totals can leave out different holdings.
  const hasCost = total.cost.value !== null;
  const hasGain = total.gain.value !== null;
  const noCost = total.cost.missing - costShorts;
  const noGain = total.gain.missing - shorts;
  const isSameLeftOut = hasCost && hasGain && noCost === noGain;
  const notes = [
    note ?? false,
    total.value.missing > 0 &&
      t('* Value leaves out {{count}} holdings with no price.', {
        count: total.value.missing,
        defaultValue_one: '* Value leaves out {{count}} holding with no price.',
      }),
    isSameLeftOut &&
      noCost > 0 &&
      t('* Cost and gain leave out {{count}} holdings with unknown cost.', {
        count: noCost,
        defaultValue_one:
          '* Cost and gain leave out {{count}} holding with unknown cost.',
      }),
    !isSameLeftOut &&
      hasCost &&
      noCost > 0 &&
      t('* Cost leaves out {{count}} holdings with unknown cost.', {
        count: noCost,
        defaultValue_one:
          '* Cost leaves out {{count}} holding with unknown cost.',
      }),
    !isSameLeftOut &&
      hasGain &&
      noGain > 0 &&
      t('* Gain leaves out {{count}} holdings with no price or unknown cost.', {
        count: noGain,
        defaultValue_one:
          '* Gain leaves out {{count}} holding with no price or unknown cost.',
      }),
    hasGain &&
      costShorts > 0 &&
      t('* Cost and gain leave out {{count}} short holdings.', {
        count: costShorts,
        defaultValue_one: '* Cost and gain leave out {{count}} short holding.',
      }),
    !hasGain &&
      hasCost &&
      costShorts > 0 &&
      t('* Cost leaves out {{count}} short holdings.', {
        count: costShorts,
        defaultValue_one: '* Cost leaves out {{count}} short holding.',
      }),
    total.day.value !== null &&
      day !== null &&
      total.waiting > 0 &&
      t(
        '* Day change leaves out {{count}} holdings with no {{date}} price yet.',
        {
          count: total.waiting,
          date: monthUtils.format(day, 'MMM d', locale),
          defaultValue_one:
            '* Day change leaves out {{count}} holding with no {{date}} price yet.',
        },
      ),
    total.day.value !== null &&
      day !== null &&
      total.later.count > 0 &&
      t('* Day change leaves out {{count}} holdings priced after {{date}}.', {
        count: total.later.count,
        date: monthUtils.format(day, 'MMM d', locale),
        defaultValue_one:
          '* Day change leaves out {{count}} holding priced after {{date}}.',
      }),
    splitSuspects > 0 &&
      t(
        'Day change is unknown for {{count}} holdings, and their values may be wrong: their prices moved by about the size of a split.',
        {
          count: splitSuspects,
          defaultValue_one:
            'Day change is unknown for {{count}} holding, and its value may be wrong: its price moved by about the size of a split.',
        },
      ),
    span.count > 0 &&
      t(
        '* Day change leaves out {{count}} holdings with no close kept for the trading day before: their rows show the change since their last close.',
        {
          count: span.count,
          defaultValue_one:
            '* Day change leaves out {{count}} holding with no close kept for the trading day before: its row shows the change since its last close.',
        },
      ),
    firsts > 0 &&
      t(
        'Day change is not known yet for {{count}} holdings new to Big Money: no earlier close is kept to compare with. It shows from the next trading day.',
        {
          count: firsts,
          defaultValue_one:
            'Day change is not known yet for {{count}} holding new to Big Money: no earlier close is kept to compare with. It shows from the next trading day.',
        },
      ),
    unknownDay > 0 &&
      t(
        'Day change is unknown for {{count}} holdings until their prices and activity are read.',
        {
          count: unknownDay,
          defaultValue_one:
            'Day change is unknown for {{count}} holding until its prices and activity are read.',
        },
      ),
  ].filter(entry => typeof entry === 'string');

  const controlStyle = {
    flex: isNarrowWidth ? '1 1 45%' : undefined,
    minWidth: 0,
  };
  const buttonStyle = isNarrowWidth
    ? { width: '100%', minHeight: 44 }
    : undefined;
  const props = {
    groups,
    total,
    whole,
    day,
    currency,
    money,
    sort,
    names,
    onReorderRows: reorderRows,
  };

  return (
    <View role="region" aria-label={title} style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2>
        <span
          role="status"
          style={{ fontSize: 12, color: theme.pageTextSubdued, flex: 1 }}
        >
          {rows.length === all.length
            ? t('{{count}} holdings', {
                count: rows.length,
                defaultValue_one: '{{count}} holding',
              })
            : t('{{count}} of {{total}} holdings', {
                count: rows.length,
                total: all.length,
              })}
        </span>
        <Search
          value={search}
          onChange={setSearch}
          placeholder={t('Search ticker or name')}
          width={isNarrowWidth ? '100%' : 210}
          height={isNarrowWidth ? 44 : undefined}
          style={{ borderColor: theme.tableBorder }}
        />
        {accounts.length > 1 && (
          <View role="group" aria-label={t('Account')} style={controlStyle}>
            <Select
              options={[
                ['', t('All accounts')],
                ...accounts.map(
                  entry => [entry.accountId, entry.name] as const,
                ),
              ]}
              value={accountId}
              onChange={setAccountId}
              style={buttonStyle}
            />
          </View>
        )}
        <View role="group" aria-label={t('Type')} style={controlStyle}>
          <Select<HoldingKind | ''>
            options={[
              ['', t('All types')],
              ...kinds.map(entry => [entry, kindLabel(t, entry)] as const),
            ]}
            value={kind}
            onChange={setKind}
            style={buttonStyle}
          />
        </View>
        {isNarrowWidth ? (
          <>
            <View role="group" aria-label={t('Group')} style={controlStyle}>
              <Select<Grouping>
                options={groupings.map(
                  option => [option.value, option.label] as const,
                )}
                value={grouping}
                onChange={setGrouping}
                style={buttonStyle}
              />
            </View>
            <View role="group" aria-label={t('Sort')} style={controlStyle}>
              <Select<SortKey>
                options={SORT_KEYS.map(
                  key =>
                    [
                      key,
                      t('Sort: {{column}}', { column: sortLabel(t, key) }),
                    ] as const,
                )}
                value={sort.key}
                onChange={key => setSort({ key, isDescending: key !== 'name' })}
                style={buttonStyle}
              />
            </View>
          </>
        ) : (
          <>
            {(hasOrder || sort.key === 'custom') && (
              <Button
                variant="bare"
                aria-pressed={sort.key === 'custom'}
                onPress={() => setSort({ key: 'custom', isDescending: true })}
                style={{
                  fontSize: 12,
                  color:
                    sort.key === 'custom'
                      ? theme.pageText
                      : theme.pageTextSubdued,
                  fontWeight: sort.key === 'custom' ? 600 : 400,
                }}
              >
                <Trans>My order</Trans>
              </Button>
            )}
            <Button
              variant="bare"
              aria-pressed={sort.key === 'move'}
              onPress={() => setSort({ key: 'move', isDescending: true })}
              style={{
                fontSize: 12,
                color:
                  sort.key === 'move' ? theme.pageText : theme.pageTextSubdued,
                fontWeight: sort.key === 'move' ? 600 : 400,
              }}
            >
              <Trans>Biggest moves first</Trans>
            </Button>
            <OptionTabs
              label={t('Group')}
              options={groupings}
              value={grouping}
              onChange={setGrouping}
            />
          </>
        )}
      </View>
      {rows.length === 0 ? (
        <View
          style={{
            alignItems: 'flex-start',
            gap: 10,
            padding: '16px 0',
            borderTop: `1px solid ${theme.tableBorder}`,
          }}
        >
          <span>
            {all.length === 0 ? (
              <Trans>No holdings have been read yet.</Trans>
            ) : (
              <Trans>No holding matches.</Trans>
            )}
          </span>
          {all.length > 0 && (
            <Button
              onPress={() => {
                setSearch('');
                setAccountId('');
                setKind('');
              }}
            >
              <Trans>Clear search and filters</Trans>
            </Button>
          )}
        </View>
      ) : isNarrowWidth ? (
        <HoldingsList {...props} />
      ) : (
        <HoldingsTable
          {...props}
          label={title}
          onSort={changeKey}
          onReorderGroups={reorderGroups}
        />
      )}
      <WealthNotes notes={notes} />
    </View>
  );
}
