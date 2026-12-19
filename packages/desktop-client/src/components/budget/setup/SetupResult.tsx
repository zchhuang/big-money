import { Trans, useTranslation } from 'react-i18next';

import { Button, ButtonWithLoading } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

import { SetupPanel } from './SetupPanel';
import { StepIntro } from './StepIntro';

type SetupResultProps = {
  month: string;
  amounts: number;
  moved: number;
  schedules: number;
  isUndone: boolean;
  /** Months after this one to the end of its year, if any. */
  copyMonths: { first: string; last: string } | null;
  isCopying: boolean;
  isCopied: boolean;
  onUndo: () => void;
  onCopy: () => void;
  onOpenBudget: () => void;
  onBack: () => void;
};

/** What setup changed, with Undo; or that it was taken back. */
export function SetupResult({
  month,
  amounts,
  moved,
  schedules,
  isUndone,
  copyMonths,
  isCopying,
  isCopied,
  onUndo,
  onCopy,
  onOpenBudget,
  onBack,
}: SetupResultProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const name = (value: string, pattern = 'MMMM') =>
    monthUtils.format(value, pattern, locale);
  const touch = isNarrowWidth ? styles.mobileMinHeight : undefined;

  if (isUndone) {
    return (
      <View style={{ gap: 14 }}>
        <StepIntro title={<Trans>Taken back. Nothing changed.</Trans>}>
          <Trans>The budget and your transactions are as they were.</Trans>
        </StepIntro>
        <Button
          onPress={onBack}
          style={{ alignSelf: 'flex-start', minHeight: touch }}
        >
          <Trans>Back to Set up</Trans>
        </Button>
      </View>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      <StepIntro
        title={
          <Trans>Budget set up for {{ month: name(month, 'MMMM yyyy') }}</Trans>
        }
      >
        {t(
          'Amounts: {{amounts}}. Yearly schedules: {{schedules}}. Past payments moved outside the month: {{moved}}.',
          { amounts, schedules, moved },
        )}
      </StepIntro>
      <SetupPanel
        style={{
          flexDirection: isNarrowWidth ? 'column' : 'row',
          alignItems: isNarrowWidth ? 'stretch' : 'center',
          flexWrap: 'wrap',
          gap: 10,
          padding: '12px 14px',
        }}
      >
        <span style={{ marginRight: 'auto' }}>
          <Trans>One change. Undo takes all of it back.</Trans>
        </span>
        {!isCopied && (
          // After copying, Undo would take back the copy first.
          <Button onPress={onUndo} style={{ minHeight: touch }}>
            <Trans>Undo</Trans>
          </Button>
        )}
        {copyMonths && (
          <ButtonWithLoading
            isLoading={isCopying}
            isDisabled={isCopied}
            onPress={onCopy}
            style={{ minHeight: touch }}
          >
            {isCopied ? (
              <Trans>
                Copied to {{ first: name(copyMonths.first) }}–
                {{ last: name(copyMonths.last) }}
              </Trans>
            ) : (
              <Trans>
                Copy to {{ first: name(copyMonths.first) }}–
                {{ last: name(copyMonths.last) }}
              </Trans>
            )}
          </ButtonWithLoading>
        )}
        <Button
          variant="primary"
          onPress={onOpenBudget}
          style={{ minHeight: touch }}
        >
          <Trans>Open the budget</Trans>
        </Button>
      </SetupPanel>
    </View>
  );
}
