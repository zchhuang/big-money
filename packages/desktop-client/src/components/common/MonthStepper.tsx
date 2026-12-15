import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgCheveronLeft,
  SvgCheveronRight,
} from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

type MonthStepperProps = {
  month: string;
  bounds: { start: string; end: string };
  /** YYYY-MM-DD: the day the page's figures are from. */
  today: string;
  onSelect: (month: string) => void;
};

/** The month a page shows, with arrows either side and a way back to today. */
export function MonthStepper({
  month,
  bounds,
  today,
  onSelect,
}: MonthStepperProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const current = monthUtils.getMonth(today);
  const size = isNarrowWidth ? styles.mobileMinHeight : 28;
  const buttonStyle = { width: size, height: size, padding: 0 };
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
          aria-label={t('Previous month')}
          isDisabled={month <= bounds.start}
          onPress={() => onSelect(monthUtils.subMonths(month, 1))}
          style={buttonStyle}
        >
          <SvgCheveronLeft width={14} height={14} />
        </Button>
        <h2
          data-testid="over-time-month"
          style={{
            margin: 0,
            minWidth: isNarrowWidth ? undefined : 150,
            textAlign: 'center',
            fontSize: 20,
            fontWeight: 600,
          }}
        >
          {monthUtils.format(month, 'MMMM yyyy', locale)}
        </h2>
        <Button
          aria-label={t('Next month')}
          isDisabled={month >= bounds.end}
          onPress={() => onSelect(monthUtils.addMonths(month, 1))}
          style={buttonStyle}
        >
          <SvgCheveronRight width={14} height={14} />
        </Button>
      </View>
      <View
        style={{
          minHeight: 18,
          marginTop: 4,
          alignItems: isNarrowWidth ? 'center' : 'flex-start',
          fontSize: 12,
          color: theme.pageTextSubdued,
        }}
      >
        {month === current ? (
          t('day {{day}} of {{count}}', {
            day: Number(today.slice(8)),
            count: Number(monthUtils.lastDayOfMonth(month).slice(8)),
          })
        ) : (
          <Button
            variant="bare"
            onPress={() => onSelect(current)}
            style={{ padding: 0, fontSize: 12, textDecoration: 'underline' }}
          >
            <Trans>Back to this month</Trans>
          </Button>
        )}
      </View>
    </View>
  );
}
