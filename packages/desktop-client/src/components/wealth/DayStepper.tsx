import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgCheveronLeft,
  SvgCheveronRight,
} from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

type DayStepperProps = {
  /** The last day shown. */
  day: string;
  /** Days shown, and stepped by: 1, or 7 for a week. */
  length: 1 | 7;
  /** The first and last days that can be shown. */
  bounds: { start: string; end: string };
  onSelect: (day: string) => void;
};

/** The day or the seven days a page shows, with arrows either side. */
export function DayStepper({ day, length, bounds, onSelect }: DayStepperProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const isWeek = length === 7;
  const first = monthUtils.subDays(day, length - 1);
  const isLatest = day === bounds.end;
  const size = isNarrowWidth ? styles.mobileMinHeight : 28;
  const buttonStyle = { width: size, height: size, padding: 0 };
  const name = (date: string, format: string) =>
    monthUtils.format(date, format, locale);

  function step(days: number) {
    const next = monthUtils.addDays(day, days);
    onSelect(next > bounds.end ? bounds.end : next);
  }

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: isNarrowWidth ? 'space-between' : undefined,
          gap: 10,
        }}
      >
        <Button
          aria-label={isWeek ? t('Previous week') : t('Previous day')}
          isDisabled={first <= bounds.start}
          onPress={() => step(-length)}
          style={buttonStyle}
        >
          <SvgCheveronLeft width={14} height={14} />
        </Button>
        <h2
          data-testid="days-shown"
          style={{
            margin: 0,
            minWidth: isNarrowWidth ? undefined : 150,
            textAlign: 'center',
            fontSize: 20,
            fontWeight: 600,
          }}
        >
          {isWeek
            ? `${name(first, 'MMM d')} – ${name(day, 'MMM d')}`
            : name(day, 'EEE, MMM d')}
        </h2>
        <Button
          aria-label={isWeek ? t('Next week') : t('Next day')}
          isDisabled={isLatest}
          onPress={() => step(length)}
          style={buttonStyle}
        >
          <SvgCheveronRight width={14} height={14} />
        </Button>
      </View>
      <View
        style={{
          minHeight: isNarrowWidth && !isLatest ? styles.mobileMinHeight : 18,
          justifyContent: isLatest ? undefined : 'center',
          marginTop: 4,
          alignItems: isNarrowWidth ? 'center' : 'flex-start',
          fontSize: 12,
        }}
      >
        {!isLatest && (
          <Button
            variant="bare"
            onPress={() => onSelect(bounds.end)}
            style={{ padding: 0, fontSize: 12, textDecoration: 'underline' }}
          >
            {isWeek ? (
              <Trans>Back to the past 7 days</Trans>
            ) : (
              <Trans>Back to today</Trans>
            )}
          </Button>
        )}
      </View>
    </View>
  );
}
