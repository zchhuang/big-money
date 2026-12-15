import { useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { useLocalPref } from '#hooks/useLocalPref';

import type { CompletedRow } from './expectedRows';
import { ScheduleMenuButton } from './ScheduleMenuButton';
import { ScheduleNameButton } from './ScheduleNameButton';
import { useScheduleActions } from './useScheduleActions';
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

function CompletedSchedule({
  row,
  text,
}: {
  row: CompletedRow;
  text: ScheduleText;
}) {
  const { t } = useTranslation();
  const rowRef = useRef<HTMLLIElement>(null);
  const actions = useScheduleActions(row.schedule);
  const name = text.name(row);
  return (
    <li
      ref={rowRef}
      data-testid="completed-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '8px 8px 8px 14px',
        borderTop: `1px solid ${theme.tableBorder}`,
        color: theme.pageTextSubdued,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <ScheduleNameButton name={name} onEdit={actions.edit} />
        <div style={{ ...styles.ellipsisText, fontSize: 12 }}>
          {[
            text.kind(row),
            text.frequency(row.schedule),
            row.payeeName,
            row.accountName,
          ]
            .filter(part => part != null)
            .join(' · ')}
        </div>
      </div>
      <Button
        variant="bare"
        aria-label={t('Restart {{name}}', { name })}
        onPress={() => void actions.restart()}
      >
        <Trans>Restart</Trans>
      </Button>
      <ScheduleMenuButton schedule={row.schedule} name={name} rowRef={rowRef} />
    </li>
  );
}
