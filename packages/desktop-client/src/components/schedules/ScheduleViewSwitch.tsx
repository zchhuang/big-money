import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

export type ScheduleView = 'list' | 'calendar';

type ScheduleViewSwitchProps = {
  view: ScheduleView;
  onChange: (view: ScheduleView) => void;
};

/** The same payments, as a list or on a calendar. */
export function ScheduleViewSwitch({
  view,
  onChange,
}: ScheduleViewSwitchProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const labels: Record<ScheduleView, string> = {
    list: t('List'),
    calendar: t('Calendar'),
  };
  return (
    <div
      role="group"
      aria-label={t('View')}
      style={{
        display: 'flex',
        flexShrink: 0,
        gap: isNarrowWidth ? 0 : 14,
        borderBottom: isNarrowWidth
          ? `1px solid ${theme.tableBorder}`
          : undefined,
      }}
    >
      {(['list', 'calendar'] as const).map(entry => {
        const isSelected = entry === view;
        return (
          <Button
            key={entry}
            variant="bare"
            aria-pressed={isSelected}
            onPress={() => onChange(entry)}
            style={{
              flex: isNarrowWidth ? 1 : undefined,
              minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
              padding: '6px 2px',
              borderRadius: 0,
              fontSize: isNarrowWidth ? 15 : 14,
              color: isSelected ? theme.pageText : theme.pageTextSubdued,
              fontWeight: isSelected ? 600 : 400,
              boxShadow: isSelected ? `inset 0 -2px 0 ${theme.brand}` : 'none',
            }}
          >
            {labels[entry]}
          </Button>
        );
      })}
    </div>
  );
}
