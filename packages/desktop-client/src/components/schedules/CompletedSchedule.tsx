import { useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import type { CompletedRow } from './expectedRows';
import { ScheduleMenuButton } from './ScheduleMenuButton';
import { ScheduleNameButton } from './ScheduleNameButton';
import { useScheduleActions } from './useScheduleActions';
import type { ScheduleText } from './useScheduleText';

/** A schedule that is over; a completed one can be started again. */
export function CompletedSchedule({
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
      {row.schedule.completed ? (
        <Button
          variant="bare"
          aria-label={t('Restart {{name}}', { name })}
          onPress={() => void actions.restart()}
        >
          <Trans>Restart</Trans>
        </Button>
      ) : (
        <span style={{ fontSize: 12 }}>
          <Trans>No dates left</Trans>
        </span>
      )}
      <ScheduleMenuButton row={row} text={text} rowRef={rowRef} />
    </li>
  );
}
