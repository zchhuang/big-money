import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { SortItem } from '@actual-app/core/shared/suggested-budget/models';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';
import { Checkbox } from '#components/forms';
import { useLocale } from '#hooks/useLocale';

import { amountFor, getPaymentsToMove, getYearlySchedules } from './setupModel';
import type { AmountEdits, Choices, SetupGroup } from './setupModel';
import { SetupPanel } from './SetupPanel';
import { StepIntro } from './StepIntro';
import { SummaryList } from './SummaryList';

type SetUpStepProps = {
  month: string;
  groups: readonly SetupGroup[];
  edits: AmountEdits;
  items: readonly SortItem[];
  choices: Choices;
  categoryNames: ReadonlyMap<string, string>;
  moveExisting: boolean;
  onMoveExisting: (value: boolean) => void;
  error: string | null;
};

const heading = { margin: 0, fontSize: 15, fontWeight: 600 } as const;
const note = {
  margin: '6px 0 0',
  fontSize: 13,
  lineHeight: 1.45,
  color: theme.pageTextSubdued,
} as const;

/** Everything one press will change, before it changes. */
export function SetUpStep({
  month,
  groups,
  edits,
  items,
  choices,
  categoryNames,
  moveExisting,
  onMoveExisting,
  error,
}: SetUpStepProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const monthName = monthUtils.format(month, 'MMMM yyyy', locale);
  const budgeted = groups
    .flatMap(({ categories }) => categories)
    .filter(category => amountFor(category, edits) > 0);
  const total = budgeted.reduce(
    (sum, category) => sum + amountFor(category, edits),
    0,
  );
  const outside = getPaymentsToMove(items, choices);
  const yearly = getYearlySchedules(items, choices);
  const nameOf = (item: SortItem) => item.payeeName || t('No payee');
  const categoryOf = (item: SortItem) =>
    (item.category && categoryNames.get(item.category)) || t('No category');

  return (
    <View style={{ gap: 18 }}>
      <StepIntro
        title={<Trans>One press sets up {{ month: monthName }}</Trans>}
      >
        <Trans>
          Nothing is written before this. All of it is one change for Undo.
        </Trans>
      </StepIntro>
      <View
        style={{
          display: 'grid',
          gridTemplateColumns: isNarrowWidth
            ? 'minmax(0, 1fr)'
            : 'repeat(auto-fit, minmax(300px, 1fr))',
          alignItems: 'start',
          gap: isNarrowWidth ? 12 : 16,
        }}
      >
        <SetupPanel label={t('Amounts')} style={{ padding: 14 }}>
          <h3 style={heading}>
            {budgeted.length === 1 ? (
              <Trans>One category amount</Trans>
            ) : (
              <Trans count={budgeted.length}>
                {{ count: budgeted.length }} category amounts
              </Trans>
            )}
          </h3>
          <SummaryList
            empty={<Trans>No amounts</Trans>}
            rows={[
              ...groups.map(group => ({
                key: group.id,
                name: group.name,
                figure: (
                  <WholeAmount
                    value={group.categories.reduce(
                      (sum, category) => sum + amountFor(category, edits),
                      0,
                    )}
                  />
                ),
              })),
              {
                key: 'total',
                name: (
                  <strong>
                    <Trans>Total</Trans>
                  </strong>
                ),
                figure: (
                  <strong>
                    <WholeAmount value={total} />
                  </strong>
                ),
              },
            ]}
          />
        </SetupPanel>
        <SetupPanel label={t('Outside the month')} style={{ padding: 14 }}>
          <h3 style={heading}>
            <Trans>Outside the month</Trans>
          </h3>
          <SummaryList
            empty={<Trans>Nothing sorted outside the month</Trans>}
            rows={outside.map(item => ({
              key: item.transactionId,
              name: (
                <>
                  {nameOf(item)},{' '}
                  {monthUtils.format(item.date, 'MMM yyyy', locale)}
                  <br />
                  <span style={{ fontSize: 13, color: theme.pageTextSubdued }}>
                    {choices[item.transactionId] === 'moved' ? (
                      <Trans>
                        from {{ category: categoryOf(item) }} to Moved to
                        investments
                      </Trans>
                    ) : (
                      <Trans>
                        from {{ category: categoryOf(item) }} to One-offs
                      </Trans>
                    )}
                  </span>
                </>
              ),
              figure: <WholeAmount value={item.amount} />,
            }))}
          />
          <p style={note}>
            <Trans>
              A group of its own, kept out of the budget's totals, alerts and
              suggestions.
            </Trans>
          </p>
          {outside.length > 0 && (
            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                marginTop: 12,
                minHeight: isNarrowWidth ? 44 : undefined,
                cursor: 'pointer',
              }}
            >
              <Checkbox
                checked={moveExisting}
                onChange={event => onMoveExisting(event.currentTarget.checked)}
                style={{ marginTop: 3, flexShrink: 0 }}
              />
              <span>
                {outside.length === 1 ? (
                  <Trans>
                    Also move the past{' '}
                    {{
                      kind:
                        choices[outside[0].transactionId] === 'oneOff'
                          ? t('one-off')
                          : t('transfer'),
                    }}{' '}
                    into Outside the month
                  </Trans>
                ) : outside.every(
                    ({ transactionId }) => choices[transactionId] === 'oneOff',
                  ) ? (
                  <Trans count={outside.length}>
                    Also move the {{ count: outside.length }} past one-offs into
                    Outside the month
                  </Trans>
                ) : (
                  <Trans count={outside.length}>
                    Also move the {{ count: outside.length }} past payments into
                    Outside the month
                  </Trans>
                )}
                <br />
                <span style={{ fontSize: 13, color: theme.pageTextSubdued }}>
                  {moveExisting ? (
                    <Trans>
                      Those months' category figures change to match.
                    </Trans>
                  ) : (
                    <Trans>
                      Unticked, they stay in their categories and are only
                      remembered as sorted.
                    </Trans>
                  )}
                </span>
              </span>
            </label>
          )}
        </SetupPanel>
        <SetupPanel label={t('Yearly schedules')} style={{ padding: 14 }}>
          <h3 style={heading}>
            <Trans>Yearly schedules</Trans>
          </h3>
          <SummaryList
            empty={<Trans>None</Trans>}
            rows={yearly.map(item => ({
              key: item.transactionId,
              name: (
                <Trans>
                  {{ payee: nameOf(item) }}, every{' '}
                  {{ month: monthUtils.format(item.date, 'MMMM', locale) }}
                </Trans>
              ),
              figure: <WholeAmount value={item.amount} />,
            }))}
          />
        </SetupPanel>
      </View>
      {error && (
        <span role="alert" style={{ color: theme.errorText }}>
          {error}
        </span>
      )}
    </View>
  );
}
