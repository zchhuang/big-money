import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useLocalPref } from '#hooks/useLocalPref';
import { useSessionState } from '#hooks/useSessionState';
import { useWideLayout } from '#hooks/useWideLayout';
import { pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

import { CompletedSchedules } from './CompletedSchedules';
import { ExpectedGroup } from './ExpectedGroup';
import { matchesFilters, NO_FILTERS, ROW_GROUPS } from './expectedRows';
import type { CompletedRow, ExpectedRow, RowGroup } from './expectedRows';
import { FoundForYou } from './FoundForYou';
import { MonthSummary } from './MonthSummary';
import { ScheduleCalendar } from './ScheduleCalendar';
import { ScheduleFilterBar } from './ScheduleFilterBar';
import { ScheduleNotice } from './ScheduleNotice';
import { ScheduleViewSwitch } from './ScheduleViewSwitch';
import { useExpectedPayments } from './useExpectedPayments';
import { useScheduleText } from './useScheduleText';

/** What is expected, when, and what it comes to this month. */
export function ExpectedPayments({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { isNarrowWidth } = useResponsive();
  const { isCentered, isExtraWide } = useWideLayout();
  const today = monthUtils.currentDay();
  const payments = useExpectedPayments(today);
  const text = useScheduleText(today);
  const [filters, setFilters] = useSessionState(
    'schedules.filters',
    NO_FILTERS,
  );
  const [view = 'list', setView] = useLocalPref('schedules.view');
  const viewSwitch = <ScheduleViewSwitch view={view} onChange={setView} />;

  const onAdd = () =>
    dispatch(pushModal({ modal: { name: 'schedule-edit', options: {} } }));
  const tools = (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: isNarrowWidth ? 'center' : 'flex-end',
        gap: 6,
        flexShrink: 0,
      }}
    >
      {!isNarrowWidth && (
        <div style={{ marginRight: 'auto' }}>{viewSwitch}</div>
      )}
      <Button
        variant="bare"
        style={{
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        }}
        onPress={() =>
          dispatch(pushModal({ modal: { name: 'schedules-discover' } }))
        }
      >
        <Trans>Find schedules</Trans>
      </Button>
      <Button
        variant="bare"
        style={{
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        }}
        onPress={() =>
          dispatch(pushModal({ modal: { name: 'schedules-upcoming-length' } }))
        }
      >
        <Trans>Change upcoming length</Trans>
      </Button>
      {!isNarrowWidth && (
        <Button variant="primary" onPress={onAdd}>
          <Trans>Add new schedule</Trans>
        </Button>
      )}
    </div>
  );

  let body: ReactNode;
  if (payments.kind === 'loading') {
    body = (
      <View style={{ alignItems: 'center', padding: 30 }}>
        <AnimatedLoading
          aria-label={t('Loading your schedules')}
          data-testid="animated-loading"
          style={{
            width: 20,
            height: 20,
            color: theme.pageTextDark,
            ...styles.delayedFadeIn,
          }}
        />
      </View>
    );
  } else if (payments.kind === 'failed') {
    body = (
      <WealthAlert onRetry={onRetry}>
        <Trans>Your schedules could not be loaded.</Trans>
      </WealthAlert>
    );
  } else if (payments.rows.length + payments.completed.length === 0) {
    body = (
      <>
        <FoundForYou text={text} />
        <ScheduleNotice title={t('Nothing tracked yet')}>
          <Trans>
            Add a payment that repeats, or let the app look for them in your
            transactions.
          </Trans>
        </ScheduleNotice>
      </>
    );
  } else {
    const isMatch = (row: CompletedRow | ExpectedRow) =>
      matchesFilters(row, filters, [
        row.name,
        row.payeeName,
        row.accountName,
        text.kind(row),
        text.frequency(row.schedule),
        ...('group' in row
          ? [
              text.state(row),
              text.amount(row.amount, row.isAbout),
              ...row.occurrences.flatMap(({ date }) => [
                text.day(date),
                text.typedDay(date),
              ]),
            ]
          : []),
      ]);
    const rows = payments.rows.filter(isMatch);
    const completed = payments.completed.filter(isMatch);
    const noMatches = rows.length + completed.length === 0 && (
      <ScheduleNotice title={t('No schedules match these filters')}>
        <Button onPress={() => setFilters(NO_FILTERS)}>
          <Trans>Clear all filters</Trans>
        </Button>
      </ScheduleNotice>
    );
    const { month } = payments.figures;
    const titles: Record<RowGroup, string> = {
      now: t('Overdue and due today'),
      soon: t('Next 7 days'),
      later: t('Later in {{month}}', { month: text.monthName(month) }),
      after: t('Next due in {{month}} or later', {
        month: text.monthName(monthUtils.addMonths(month, 1)),
      }),
      paid: t('Paid in {{month}}', { month: text.monthName(month) }),
      unmatched: t('No payment linked'),
      earlier: t('Earlier dates with no payment linked'),
    };
    const isMissing = (group: RowGroup) =>
      group === 'unmatched' || group === 'earlier';
    const isLookingFor = filters.state != null || filters.search !== '';
    const accounts = new Map(
      [...payments.rows, ...payments.completed].flatMap(
        ({ schedule, accountName }) =>
          accountName == null ? [] : [[schedule._account, accountName]],
      ),
    );

    const shownGroups = ROW_GROUPS.filter(
      group =>
        // On the calendar everything else has its day.
        (view === 'list' || group === 'earlier') &&
        rows.some(row => row.group === group),
    );
    const isSoon = (group: RowGroup) => group === 'now' || group === 'soon';
    const soonGroups = shownGroups.filter(isSoon);
    const laterGroups = shownGroups.filter(group => !isSoon(group));
    // What to act on beside the rest, when there is some of each.
    const isSplit =
      isExtraWide && soonGroups.length > 0 && laterGroups.length > 0;

    const renderGroup = (group: RowGroup) => {
      const groupRows = rows.filter(row => row.group === group);
      return (
        <ExpectedGroup
          // A search opens what it found; folding starts over after.
          key={`${group}/${isLookingFor}`}
          title={titles[group]}
          rows={groupRows}
          text={text}
          hasTotal={group !== 'after' && !isMissing(group)}
          isFolded={(group === 'paid' || isMissing(group)) && !isLookingFor}
          note={
            isMissing(group) && (
              <Trans>
                The app moved past these dates and no payment is linked to them.
                They were skipped, or paid without being linked, so they are in
                no total.
              </Trans>
            )
          }
        />
      );
    };

    body = (
      <>
        <MonthSummary
          figures={payments.figures}
          rows={payments.rows}
          text={text}
        />
        <FoundForYou text={text} />
        <ScheduleFilterBar
          filters={filters}
          onChange={setFilters}
          accounts={[...accounts]
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name))}
        />
        {view === 'list' && noMatches}
        {view === 'calendar' && (
          <ScheduleCalendar
            source={payments.source}
            today={today}
            rows={rows}
            isMatch={isMatch}
            noMatches={noMatches}
            text={text}
          />
        )}
        {isSplit ? (
          <View
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              alignItems: 'start',
              gap: 32,
            }}
          >
            <View style={{ gap: 18 }}>{soonGroups.map(renderGroup)}</View>
            <View style={{ gap: 18 }}>{laterGroups.map(renderGroup)}</View>
          </View>
        ) : (
          shownGroups.map(renderGroup)
        )}
        <CompletedSchedules rows={completed} text={text} />
      </>
    );
  }

  return (
    <View
      style={{
        flexShrink: 0,
        gap: isNarrowWidth ? 14 : 18,
        width: '100%',
        maxWidth: isCentered ? undefined : 1180,
        paddingBottom: isNarrowWidth ? MOBILE_NAV_HEIGHT + 20 : 32,
      }}
    >
      {isNarrowWidth ? viewSwitch : tools}
      {body}
      {isNarrowWidth && tools}
    </View>
  );
}
