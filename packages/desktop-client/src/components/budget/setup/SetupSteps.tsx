import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import type { SetupStep } from './steps';
import { useStepLabels } from './steps';

type SetupStepsProps = {
  steps: readonly SetupStep[];
  current: SetupStep;
  /** Steps after the result is shown cannot be gone back to. */
  isDisabled?: boolean;
  onSelect: (step: SetupStep) => void;
};

/** The steps as segments; numbers only on a phone. */
export function SetupSteps({
  steps,
  current,
  isDisabled,
  onSelect,
}: SetupStepsProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labels = useStepLabels();
  return (
    <nav
      aria-label={t('Steps')}
      style={{
        display: 'flex',
        alignSelf: isNarrowWidth ? 'stretch' : 'flex-start',
        maxWidth: '100%',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        overflow: 'hidden',
      }}
    >
      {steps.map((step, index) => {
        const isCurrent = step === current;
        return (
          <Button
            key={step}
            variant="bare"
            isDisabled={isDisabled}
            aria-current={isCurrent ? 'step' : undefined}
            aria-label={
              isNarrowWidth
                ? t('Step {{number}}: {{name}}', {
                    number: index + 1,
                    name: labels[step],
                  })
                : undefined
            }
            onPress={() => onSelect(step)}
            style={{
              flex: isNarrowWidth ? 1 : undefined,
              gap: 6,
              minHeight: isNarrowWidth ? styles.mobileMinHeight : 32,
              padding: isNarrowWidth ? '6px 4px' : '6px 14px',
              borderRadius: 0,
              borderRight:
                index < steps.length - 1
                  ? `1px solid ${theme.tableBorder}`
                  : undefined,
              fontSize: 13,
              fontWeight: isCurrent ? 600 : 400,
              color: isCurrent ? theme.pageText : theme.pageTextSubdued,
              backgroundColor: isCurrent ? theme.tableBorder : undefined,
            }}
          >
            <span>{index + 1}</span>
            {!isNarrowWidth && <span>{labels[step]}</span>}
          </Button>
        );
      })}
    </nav>
  );
}
