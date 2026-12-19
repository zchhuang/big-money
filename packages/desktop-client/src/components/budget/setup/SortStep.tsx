import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  SortItem,
  SpendingKind,
} from '@actual-app/core/shared/suggested-budget/models';

import type { Choices } from './setupModel';
import { SetupPanel } from './SetupPanel';
import { SortItemRow } from './SortItemRow';
import { SortSummary } from './SortSummary';
import { StepIntro } from './StepIntro';

type SortStepProps = {
  items: readonly SortItem[];
  categoryNames: ReadonlyMap<string, string>;
  choices: Choices;
  unit: number;
  onChoose: (transactionId: string, kind: SpendingKind) => void;
  onTakeSuggestions: () => void;
};

const SECTIONS: readonly SpendingKind[] = [
  'moved',
  'yearly',
  'oneOff',
  'usual',
];

/** The payments that may not be usual, by what they look like. */
export function SortStep({
  items,
  categoryNames,
  choices,
  unit,
  onChoose,
  onTakeSuggestions,
}: SortStepProps) {
  const { t } = useTranslation();
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const left = items.filter(
    ({ transactionId }) => !(transactionId in choices),
  ).length;
  const headings: Record<SpendingKind, { title: string; why: string }> = {
    moved: {
      title: t('Moved, not spent'),
      why: t('Money that went to your own accounts outside the budget.'),
    },
    yearly: {
      title: t('Once a year?'),
      why: t(
        'Large payments in a category that is otherwise quiet, or one paid again a year later.',
      ),
    },
    oneOff: {
      title: t('One-offs?'),
      why: t("Single purchases far above their category's other months."),
    },
    usual: {
      title: t('Probably usual'),
      why: t('Shown so you can call it yearly if you want it spread.'),
    },
  };

  return (
    <View style={{ gap: 18 }}>
      <StepIntro
        title={
          items.length === 0 ? (
            <Trans>Nothing stood out</Trans>
          ) : left === 0 ? (
            <Trans>All sorted</Trans>
          ) : (
            <Trans count={left}>
              {{ count: left }} of {{ total: items.length }} left to sort
            </Trans>
          )
        }
      >
        {items.length === 0 ? (
          <Trans>
            No payment looks like a one-off, a yearly cost or money moved out.
            Everything counts as usual spending.
          </Trans>
        ) : (
          <Trans>
            The dashed choice is the suggestion. Nothing is marked until you
            choose.
          </Trans>
        )}
      </StepIntro>
      {items.length > 0 && (
        <View
          style={{
            display: 'grid',
            gridTemplateColumns: atLeastMediumWidth
              ? 'minmax(0, 1fr) 340px'
              : 'minmax(0, 1fr)',
            alignItems: 'start',
            gap: isNarrowWidth ? 12 : 16,
          }}
        >
          <View style={{ gap: isNarrowWidth ? 12 : 16 }}>
            <View
              role="region"
              aria-label={t('Payments to sort')}
              style={{
                display: 'grid',
                // On a wide window the kinds stand side by side.
                gridTemplateColumns:
                  'repeat(auto-fit, minmax(min(100%, 640px), 1fr))',
                alignItems: 'start',
                gap: isNarrowWidth ? 12 : 16,
              }}
            >
              {SECTIONS.map(kind => {
                const ofKind = items.filter(item => item.suggested === kind);
                if (ofKind.length === 0) return null;
                return (
                  <SetupPanel key={kind} label={headings[kind].title}>
                    <h3
                      style={{
                        margin: 0,
                        padding: '14px 14px 2px',
                        fontSize: 15,
                        fontWeight: 600,
                      }}
                    >
                      {headings[kind].title}
                      <span
                        style={{
                          marginLeft: 6,
                          fontWeight: 400,
                          color: theme.pageTextSubdued,
                        }}
                      >
                        {ofKind.length}
                      </span>
                    </h3>
                    <p
                      style={{
                        margin: 0,
                        padding: '0 14px 8px',
                        fontSize: 13,
                        color: theme.pageTextSubdued,
                      }}
                    >
                      {headings[kind].why}
                    </p>
                    <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                      {ofKind.map(item => (
                        <SortItemRow
                          key={item.transactionId}
                          item={item}
                          categoryName={
                            (item.category &&
                              categoryNames.get(item.category)) ||
                            t('No category')
                          }
                          value={choices[item.transactionId]}
                          onChange={value =>
                            onChoose(item.transactionId, value)
                          }
                        />
                      ))}
                    </ul>
                  </SetupPanel>
                );
              })}
            </View>
            {left > 0 && (
              <Button
                variant="normal"
                onPress={onTakeSuggestions}
                style={{
                  alignSelf: isNarrowWidth ? 'stretch' : 'flex-start',
                  minHeight: isNarrowWidth ? styles.mobileMinHeight : 32,
                }}
              >
                <Trans count={left}>
                  Take the suggestions for the {{ count: left }} left
                </Trans>
              </Button>
            )}
          </View>
          <SortSummary items={items} choices={choices} unit={unit} />
        </View>
      )}
    </View>
  );
}
