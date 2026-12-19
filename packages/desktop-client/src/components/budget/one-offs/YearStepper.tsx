import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgCheveronLeft,
  SvgCheveronRight,
} from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { View } from '@actual-app/components/view';

type YearStepperProps = {
  year: string;
  /** The first and last years there is a budget for. */
  first: string;
  last: string;
  onSelect: (year: string) => void;
};

/** The year the tally is for, with arrows either side. */
export function YearStepper({ year, first, last, onSelect }: YearStepperProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const size = isNarrowWidth ? styles.mobileMinHeight : 28;
  const buttonStyle = { width: size, height: size, padding: 0 };
  const step = (by: number) => String(Number(year) + by);
  return (
    <View
      role="group"
      aria-label={t('Year')}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: isNarrowWidth ? 'space-between' : undefined,
        gap: 10,
      }}
    >
      <Button
        aria-label={t('Previous year')}
        isDisabled={year <= first}
        onPress={() => onSelect(step(-1))}
        style={buttonStyle}
      >
        <SvgCheveronLeft width={14} height={14} />
      </Button>
      <h2
        data-testid="one-offs-year"
        style={{
          margin: 0,
          minWidth: isNarrowWidth ? undefined : 70,
          textAlign: 'center',
          fontSize: 20,
          fontWeight: 600,
          ...styles.tnum,
        }}
      >
        {year}
      </h2>
      <Button
        aria-label={t('Next year')}
        isDisabled={year >= last}
        onPress={() => onSelect(step(1))}
        style={buttonStyle}
      >
        <SvgCheveronRight width={14} height={14} />
      </Button>
    </View>
  );
}
