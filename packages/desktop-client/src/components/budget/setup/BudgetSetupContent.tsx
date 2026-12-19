import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  SetupPlan,
  SpendingKind,
} from '@actual-app/core/shared/suggested-budget/models';
import { useMutation } from '@tanstack/react-query';

import { WholeAmount } from '#components/budget/suggest/WholeAmount';
import { useNavigate } from '#hooks/useNavigate';
import { undo } from '#undo';

import { AmountsStep } from './AmountsStep';
import { LookBackStep } from './LookBackStep';
import { SetupBar } from './SetupBar';
import { amountFor, buildSetupPlan, hasEnoughHistory } from './setupModel';
import type { AmountEdits, Choices } from './setupModel';
import { SetupResult } from './SetupResult';
import { SetUpStep } from './SetUpStep';
import { SetupSteps } from './SetupSteps';
import { SortStep } from './SortStep';
import { getSteps, useStepLabels } from './steps';
import type { SetupStep } from './steps';
import type { BudgetSetupData } from './useBudgetSetup';

type BudgetSetupContentProps = {
  data: BudgetSetupData;
  choices: Choices;
  onChoose: (transactionId: string, kind: SpendingKind) => void;
  onTakeSuggestions: () => void;
  /** How many of the last full months a usual one comes from. */
  window: number;
  onWindowChange: (window: number) => void;
};

/** The steps, what was entered in them, and the one press that writes. */
export function BudgetSetupContent({
  data,
  choices,
  onChoose,
  onTakeSuggestions,
  window,
  onWindowChange,
}: BudgetSetupContentProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const labels = useStepLabels();
  const steps = getSteps(hasEnoughHistory(data.fullMonths));
  const [step, setStep] = useState<SetupStep>('lookBack');
  const [edits, setEdits] = useState<AmountEdits>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [moveExisting, setMoveExisting] = useState(false);
  const [isUndone, setIsUndone] = useState(false);
  const { month, groups, items } = data;
  const index = steps.indexOf(step);
  const categories = groups.flatMap(group => group.categories);
  const categoryNames = new Map(categories.map(({ id, name }) => [id, name]));
  const total = categories.reduce(
    (sum, category) => sum + amountFor(category, edits),
    0,
  );

  const setUp = useMutation({
    mutationFn: (plan: SetupPlan) => send('budget/setup', plan),
    // The budget is on this device.
    networkMode: 'always',
  });
  const written =
    setUp.data && setUp.data.error === null ? setUp.variables : null;
  const copy = useMutation({
    mutationFn: async (plan: SetupPlan) => {
      for (const { category, amount } of plan.amounts) {
        if (amount > 0) {
          await send('budget/copy-until-year-end', { month, category });
        }
      }
    },
    networkMode: 'always',
  });
  const error = setUp.isError
    ? t('The budget could not be set up. Nothing was changed. Try again.')
    : setUp.data?.error === 'changed'
      ? t('Your budget changed in the meantime. Look again, then confirm.')
      : null;

  const go = (next: SetupStep) => {
    setStep(next);
    setUp.reset();
    setIsUndone(false);
  };
  const yearEnd = monthUtils.getYearEnd(month);

  if (written) {
    return (
      <>
        <SetupSteps steps={steps} current={step} isDisabled onSelect={go} />
        <SetupResult
          month={month}
          amounts={written.amounts.filter(({ amount }) => amount > 0).length}
          moved={
            written.moveExisting
              ? written.choices.filter(
                  ({ kind }) => kind === 'oneOff' || kind === 'moved',
                ).length
              : 0
          }
          schedules={written.yearly.length}
          isUndone={isUndone}
          copyMonths={
            yearEnd > month
              ? { first: monthUtils.nextMonth(month), last: yearEnd }
              : null
          }
          isCopying={copy.isPending}
          isCopied={copy.isSuccess}
          onUndo={() => {
            undo();
            setIsUndone(true);
          }}
          onCopy={() => copy.mutate(written)}
          onOpenBudget={() => void navigate('/budget')}
          onBack={() => go('setUp')}
        />
      </>
    );
  }

  const nextLabel: Record<SetupStep, string> = {
    lookBack: steps.includes('sort') ? t('Sort the payments') : t('Amounts'),
    sort: t('Amounts'),
    amounts: t('Review the change'),
    setUp: t('Set up budget'),
  };

  return (
    <>
      <SetupSteps steps={steps} current={step} onSelect={go} />
      {step === 'lookBack' && (
        <LookBackStep
          data={data}
          choices={choices}
          window={window}
          onWindowChange={onWindowChange}
        />
      )}
      {step === 'sort' && (
        <SortStep
          items={items}
          categoryNames={categoryNames}
          choices={choices}
          unit={data.unit}
          onChoose={onChoose}
          onTakeSuggestions={onTakeSuggestions}
        />
      )}
      {step === 'amounts' && (
        <AmountsStep
          groups={groups}
          edits={edits}
          choices={choices}
          usualMonths={data.suggestion.coverage.full.length}
          usualIncome={data.suggestion.usualIncome}
          openId={openId}
          onOpen={setOpenId}
          onEdit={(id, amount) =>
            setEdits(current => ({ ...current, [id]: amount }))
          }
          onSort={steps.includes('sort') ? () => go('sort') : undefined}
        />
      )}
      {step === 'setUp' && (
        <SetUpStep
          month={month}
          groups={groups}
          edits={edits}
          items={items}
          choices={choices}
          categoryNames={categoryNames}
          moveExisting={moveExisting}
          onMoveExisting={setMoveExisting}
          error={error}
        />
      )}
      <SetupBar
        status={
          step === 'amounts' ? (
            <Trans>
              <strong>
                <WholeAmount value={total} />
              </strong>{' '}
              a month
            </Trans>
          ) : (
            t('Step {{number}} of {{count}}: {{name}}', {
              number: index + 1,
              count: steps.length,
              name: labels[step],
            })
          )
        }
        next={nextLabel[step]}
        isFinal={step === 'setUp'}
        isWorking={setUp.isPending}
        onBack={index > 0 ? () => go(steps[index - 1]) : null}
        onCancel={() => void navigate('/budget')}
        onNext={() => {
          if (step !== 'setUp') {
            go(steps[index + 1]);
            return;
          }
          setUp.mutate(
            buildSetupPlan({
              month,
              groups,
              edits,
              items,
              choices,
              transactions: data.transactions,
              moveExisting,
            }),
          );
        }}
      />
    </>
  );
}
