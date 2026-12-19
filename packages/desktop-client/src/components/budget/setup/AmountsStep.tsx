import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';

import { SetupAmountRow } from './SetupAmountRow';
import { SetupDetails } from './SetupDetails';
import { amountFor } from './setupModel';
import type {
  AmountEdits,
  Choices,
  SetupCategory,
  SetupGroup,
} from './setupModel';
import { SetupPanel } from './SetupPanel';
import { StepIntro } from './StepIntro';

type AmountsStepProps = {
  groups: readonly SetupGroup[];
  edits: AmountEdits;
  choices: Choices;
  usualMonths: number;
  usualIncome: number | null;
  openId: string | null;
  onOpen: (id: string | null) => void;
  onEdit: (id: string, amount: number) => void;
  onSort?: () => void;
};

/** Each category's amount, with the reason and the months behind it. */
export function AmountsStep({
  groups,
  edits,
  choices,
  usualMonths,
  usualIncome,
  openId,
  onOpen,
  onEdit,
  onSort,
}: AmountsStepProps) {
  const { t } = useTranslation();
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const isBeside = atLeastMediumWidth;
  const categories = groups.flatMap(group => group.categories);
  const total = categories.reduce(
    (sum, category) => sum + amountFor(category, edits),
    0,
  );
  // Beside the list one is always open: first one with something left out.
  const open =
    categories.find(({ id }) => id === openId) ??
    (isBeside
      ? (categories.find(
          ({ leftOut, yearly }) => leftOut.length + yearly.length > 0,
        ) ?? categories[0])
      : undefined);
  const details = (category: SetupCategory) => (
    <SetupDetails category={category} choices={choices} onSort={onSort} />
  );

  return (
    <View style={{ gap: 18 }}>
      <StepIntro
        title={
          usualIncome != null ? (
            <Trans>
              These come to <WholeAmount value={total} /> a month, against usual
              income of <WholeAmount value={usualIncome} />
            </Trans>
          ) : (
            <Trans>
              These come to <WholeAmount value={total} /> a month
            </Trans>
          )
        }
      >
        <Trans count={usualMonths}>
          From the last {{ count: usualMonths }} months, with what you sorted
          left out. Each strip shows the months as dots, the range as a band and
          the median as a line; a ring is a month before something was left out
          of it. Change any amount.
        </Trans>
      </StepIntro>
      {categories.length === 0 ? (
        <p style={{ margin: 0, color: theme.pageTextSubdued }}>
          <Trans>There is no spending to budget from yet.</Trans>
        </p>
      ) : (
        <View
          style={{
            display: 'grid',
            gridTemplateColumns: isBeside
              ? 'minmax(0, 1fr) 400px'
              : 'minmax(0, 1fr)',
            alignItems: 'start',
            gap: 16,
          }}
        >
          <View
            style={{
              display: 'grid',
              // On a wide window groups stand side by side, not longer rows.
              gridTemplateColumns:
                'repeat(auto-fit, minmax(min(100%, 560px), 1fr))',
              alignItems: 'start',
              gap: isNarrowWidth ? 10 : 16,
            }}
          >
            {groups.map(group => {
              return (
                <SetupPanel key={group.id} label={group.name}>
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      gap: 10,
                      padding: isNarrowWidth
                        ? '12px 10px 6px'
                        : '12px 14px 6px',
                    }}
                  >
                    <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                      {group.name}
                    </h3>
                    <span
                      style={{ fontSize: 13, color: theme.pageTextSubdued }}
                    >
                      <Trans>
                        <WholeAmount
                          value={group.categories.reduce(
                            (sum, category) => sum + amountFor(category, edits),
                            0,
                          )}
                        />{' '}
                        a month · usual{' '}
                        <WholeAmount
                          value={group.categories.reduce(
                            (sum, { usual }) => sum + (usual?.average ?? 0),
                            0,
                          )}
                        />
                      </Trans>
                    </span>
                  </View>
                  <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                    {group.categories.map(category => (
                      <SetupAmountRow
                        key={category.id}
                        category={category}
                        amount={amountFor(category, edits)}
                        isOpen={category.id === open?.id}
                        onOpen={() =>
                          onOpen(
                            !isBeside && category.id === openId
                              ? null
                              : category.id,
                          )
                        }
                        onChange={amount => onEdit(category.id, amount)}
                      >
                        {!isBeside &&
                          category.id === open?.id &&
                          details(category)}
                      </SetupAmountRow>
                    ))}
                  </ul>
                </SetupPanel>
              );
            })}
          </View>
          {isBeside && open && (
            <SetupPanel
              label={t('About {{category}}', { category: open.name })}
              style={{ position: 'sticky', top: 0, gap: 10, padding: 16 }}
            >
              <h3 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
                {open.name}
              </h3>
              {details(open)}
            </SetupPanel>
          )}
        </View>
      )}
    </View>
  );
}
