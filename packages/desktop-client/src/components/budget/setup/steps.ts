import { useTranslation } from 'react-i18next';

export type SetupStep = 'lookBack' | 'sort' | 'amounts' | 'setUp';

/** With too little history there is nothing to sort, so Sort is skipped. */
export function getSteps(hasEnoughHistory: boolean): readonly SetupStep[] {
  return hasEnoughHistory
    ? ['lookBack', 'sort', 'amounts', 'setUp']
    : ['lookBack', 'amounts', 'setUp'];
}

export function useStepLabels(): Record<SetupStep, string> {
  const { t } = useTranslation();
  return {
    lookBack: t('Look back'),
    sort: t('Sort'),
    amounts: t('Amounts'),
    setUp: t('Set up'),
  };
}
