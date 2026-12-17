import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { MONTHS_TO_COMPARE } from '@actual-app/core/shared/suggested-budget/oneOffs';
import { useMutation } from '@tanstack/react-query';

import { useLocale } from '#hooks/useLocale';
import { useNavigate } from '#hooks/useNavigate';
import { useUndo } from '#hooks/useUndo';

import { ApplyBar } from './ApplyBar';
import { BasisList } from './BasisList';
import { CategoryDetails } from './CategoryDetails';
import { amountOf, isIncluded, plannedFor } from './draft';
import type { Draft } from './draft';
import { HistoryChart } from './HistoryChart';
import { SuggestionGroup } from './SuggestionGroup';
import { SuggestionVerdict } from './SuggestionVerdict';
import type { SuggestedBudgetState } from './useSuggestedBudget';

type SuggestedBudgetContentProps = Extract<
  SuggestedBudgetState,
  { kind: 'ready' }
> & { onCount: (oneOffId: string, isCounted: boolean) => void };

/** The proposal to look over. Only the button at its foot writes anything. */
export function SuggestedBudgetContent({
  suggestion,
  accountNames,
  isWithoutBills,
  onCount,
}: SuggestedBudgetContentProps) {
  const { t } = useTranslation();
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const locale = useLocale();
  const navigate = useNavigate();
  const { showUndoNotification } = useUndo();
  const [draft, setDraft] = useState<Draft>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const { month, groups, months } = suggestion;

  const monthName = monthUtils.format(month, 'MMMM', locale);
  const categories = groups.flatMap(group => group.categories);
  // Wide enough, the details stand beside the list, starting with a category
  // that has something to look at.
  const isBeside = atLeastMediumWidth;
  const open =
    categories.find(({ id }) => id === openId) ??
    (isBeside
      ? (categories.find(({ oneOffs }) => oneOffs.length > 0) ?? categories[0])
      : undefined);
  const details = open && (
    <CategoryDetails category={open} month={month} onCount={onCount} />
  );
  const included = categories.filter(category => isIncluded(category, draft));
  const planned = categories.reduce(
    (total, category) => total + plannedFor(category, draft),
    0,
  );

  const apply = useMutation({
    mutationFn: () =>
      send('budget/set-amounts', {
        month,
        amounts: included.map(category => ({
          category: category.id,
          amount: amountOf(category, draft),
          was: category.budgeted,
        })),
      }),
    // The budget is on this device.
    networkMode: 'always',
    onSuccess: result => {
      if (result) return;
      showUndoNotification({
        message:
          included.length === 1
            ? t('One category budgeted for {{month}}.', { month: monthName })
            : t('{{count}} categories budgeted for {{month}}.', {
                count: included.length,
                month: monthName,
              }),
      });
      void navigate('/budget');
    },
  });
  const error = apply.isError
    ? t('The budget could not be changed. Try again.')
    : apply.data
      ? t('Your budget changed in the meantime. Look again, then confirm.')
      : null;

  return (
    <>
      <SuggestionVerdict suggestion={suggestion} planned={planned} />
      <View
        style={{
          display: 'grid',
          gridTemplateColumns: atLeastMediumWidth
            ? 'minmax(0, 1fr) 340px'
            : 'minmax(0, 1fr)',
          alignItems: 'start',
          gap: isNarrowWidth ? 16 : 28,
        }}
      >
        <HistoryChart months={months} planned={planned} month={month} />
        <BasisList
          suggestion={suggestion}
          accountNames={accountNames}
          isWithoutBills={isWithoutBills}
        />
      </View>
      {categories.length > 0 && (
        <>
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {suggestion.coverage.full.length < MONTHS_TO_COMPARE ? (
              <Trans>
                Each amount is what was spent, rounded up, or what is due.
                Change any amount, and tick what you want to budget.
              </Trans>
            ) : (
              <Trans>
                Each amount is a usual month and about 10% more, rounded up.
                What is the same every month, and bills, get nothing extra.
                Change any amount, or untick what you do not want to budget.
              </Trans>
            )}
          </span>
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
                gridTemplateColumns: isNarrowWidth
                  ? 'minmax(0, 1fr)'
                  : 'repeat(auto-fit, minmax(440px, 1fr))',
                alignItems: 'start',
                gap: isNarrowWidth ? 10 : 16,
              }}
            >
              {groups.map(group => (
                <SuggestionGroup
                  key={group.id}
                  group={group}
                  draft={draft}
                  onEdit={(id, edit) =>
                    setDraft(current => ({
                      ...current,
                      [id]: { ...current[id], ...edit },
                    }))
                  }
                  openId={open?.id ?? null}
                  onOpen={id =>
                    // Beside the list one is always open.
                    setOpenId(!isBeside && id === openId ? null : id)
                  }
                  details={isBeside ? undefined : details}
                />
              ))}
            </View>
            {isBeside && open && (
              <View
                role="region"
                aria-label={t('About {{category}}', { category: open.name })}
                style={{
                  position: 'sticky',
                  top: 0,
                  gap: 10,
                  padding: 16,
                  border: `1px solid ${theme.tableBorder}`,
                  borderRadius: 6,
                  backgroundColor: theme.tableBackground,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
                  {open.name}
                </h3>
                {details}
              </View>
            )}
          </View>
          <ApplyBar
            month={month}
            planned={planned}
            count={included.length}
            error={error}
            isApplying={apply.isPending}
            onApply={() => apply.mutate()}
          />
        </>
      )}
    </>
  );
}
