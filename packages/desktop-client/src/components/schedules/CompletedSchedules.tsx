import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { useLocalPref } from '#hooks/useLocalPref';

import { CompletedSchedule } from './CompletedSchedule';
import type { CompletedRow } from './expectedRows';
import type { ScheduleText } from './useScheduleText';

type CompletedSchedulesProps = { rows: CompletedRow[]; text: ScheduleText };

/** Schedules that are over, out of the way until asked for. */
export function CompletedSchedules({ rows, text }: CompletedSchedulesProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [isShown = false, setIsShown] = useLocalPref('schedules.showCompleted');

  if (rows.length === 0) {
    return null;
  }
  return (
    <section aria-label={t('Completed schedules')} style={{ flexShrink: 0 }}>
      <Button
        variant="bare"
        aria-expanded={isShown}
        style={{
          marginLeft: 8,
          color: theme.pageTextSubdued,
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        }}
        onPress={() => setIsShown(!isShown)}
      >
        {isShown
          ? t('Hide completed schedules')
          : t('Show completed schedules ({{count}})', { count: rows.length })}
      </Button>
      {isShown && (
        <ul style={{ margin: '6px 0 0', padding: 0, listStyle: 'none' }}>
          {rows.map(row => (
            <CompletedSchedule key={row.key} row={row} text={text} />
          ))}
        </ul>
      )}
    </section>
  );
}
