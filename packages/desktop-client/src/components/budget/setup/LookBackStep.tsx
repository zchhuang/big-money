import { Trans } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';
import { PortfolioLink as TextLink } from '#components/portfolio/PortfolioLink';
import { useLocale } from '#hooks/useLocale';

import { Fact } from './Fact';
import { KindKey } from './KindKey';
import { KindMonths } from './KindMonths';
import {
  getFullMonths,
  getLookBackColumns,
  hasEnoughHistory,
} from './setupModel';
import type { Choices } from './setupModel';
import { StepIntro } from './StepIntro';
import type { BudgetSetupData } from './useBudgetSetup';
import { WindowPicker } from './WindowPicker';

type LookBackStepProps = {
  data: BudgetSetupData;
  choices: Choices;
  window: number;
  onWindowChange: (window: number) => void;
};

/** Twelve months as they were, and which of them a usual month comes from. */
export function LookBackStep({
  data,
  choices,
  window,
  onWindowChange,
}: LookBackStepProps) {
  const locale = useLocale();
  const { suggestion, groups, items } = data;
  const months = getFullMonths(suggestion);
  const partial = suggestion.coverage.partial?.month ?? null;
  const usualMonths = suggestion.coverage.full;
  const columns = getLookBackColumns({ suggestion, items, choices });
  const name = (month: string) => monthUtils.format(month, 'MMMM yyyy', locale);
  const usual = groups
    .flatMap(({ categories }) => categories)
    .reduce((total, { usual: entry }) => total + (entry?.average ?? 0), 0);
  const notUsual = items.reduce((total, { amount }) => total + amount, 0);
  const isEnough = hasEnoughHistory(data.fullMonths);

  return (
    <View style={{ gap: 18 }}>
      {months.length === 0 ? (
        <StepIntro title={<Trans>No full month to look back on yet</Trans>}>
          <Trans>
            Setup works from whole months of spending. Once one has passed, what
            was spent can be budgeted.
          </Trans>
        </StepIntro>
      ) : !isEnough ? (
        <StepIntro
          title={
            months.length === 1 ? (
              <Trans>One full month to go by</Trans>
            ) : (
              <Trans>Two full months to go by</Trans>
            )
          }
        >
          <Trans>
            That is too little to tell usual spending from what came once, so
            there is nothing to sort. The amounts are what was spent, for you to
            judge.
          </Trans>
        </StepIntro>
      ) : (
        <StepIntro
          title={
            notUsual > 0 ? (
              <Trans>
                A usual month came to about <WholeAmount value={usual} />. The{' '}
                {{ count: months.length }} months add{' '}
                <WholeAmount value={notUsual} /> more that may not be usual.
              </Trans>
            ) : (
              <Trans>
                A usual month came to about <WholeAmount value={usual} />
              </Trans>
            )
          }
        >
          <Trans>
            {{ first: name(months[0]) }} to{' '}
            {{ last: name(months[months.length - 1]) }}. Large payments are
            shown by what they look like; you decide what they are in the next
            step.
          </Trans>
        </StepIntro>
      )}
      {columns.length > 0 && (
        <View style={{ gap: 10 }}>
          <KindMonths months={columns} />
          <KindKey />
          {isEnough && (
            <WindowPicker
              value={window}
              fullMonths={data.fullMonths}
              onChange={onWindowChange}
            />
          )}
          {isEnough && (
            <span style={{ fontSize: 13, color: theme.pageTextSubdued }}>
              <Trans count={usualMonths.length}>
                A usual month is worked out from the last{' '}
                {{ count: usualMonths.length }} months, shown brighter. All{' '}
                {{ total: months.length }} are read to find what comes once a
                year.
              </Trans>
            </span>
          )}
        </View>
      )}
      <View
        style={{
          display: 'grid',
          gridTemplateColumns:
            'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
          borderTop: `1px solid ${theme.tableBorder}`,
        }}
      >
        <Fact figure={months.length}>
          {partial ? (
            <Trans>
              full months; {{ month: name(partial) }} is partial and not counted
            </Trans>
          ) : (
            <Trans>full months, none partial</Trans>
          )}
        </Fact>
        {isEnough && (
          <Fact figure={items.length}>
            <Trans>payments to sort</Trans>
          </Fact>
        )}
        {suggestion.uncategorized.count > 0 && (
          <Fact figure={suggestion.uncategorized.count}>
            <Trans count={suggestion.uncategorized.count}>
              purchases with no category,{' '}
              <WholeAmount value={suggestion.uncategorized.perMonth} /> a month,
              not counted
            </Trans>{' '}
            ·{' '}
            <TextLink to="/review">
              <Trans>Review them</Trans>
            </TextLink>
          </Fact>
        )}
        {suggestion.usualIncome != null && (
          <Fact figure={<WholeAmount value={suggestion.usualIncome} />}>
            <Trans>usual income a month</Trans>
          </Fact>
        )}
      </View>
    </View>
  );
}
