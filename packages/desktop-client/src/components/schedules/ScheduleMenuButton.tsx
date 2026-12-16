import { useRef } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgDotsHorizontalTriple } from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';

import { useContextMenu } from '#hooks/useContextMenu';

import type { CompletedRow, ExpectedRow } from './expectedRows';
import { useDateActions } from './useDateActions';
import { useScheduleActions } from './useScheduleActions';
import type { ScheduleText } from './useScheduleText';

type ScheduleMenuButtonProps = {
  row: CompletedRow | ExpectedRow;
  text: ScheduleText;
  /** Right-clicking anywhere on it opens the same menu. */
  rowRef: RefObject<HTMLElement | null>;
};

/** Every action on a schedule, behind one button and a right-click. */
export function ScheduleMenuButton({
  row,
  text,
  rowRef,
}: ScheduleMenuButtonProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { schedule } = row;
  const name = text.name(row);
  const actions = useScheduleActions(schedule);
  const dateActions = useDateActions(row, text);

  useContextMenu({
    triggerRef: rowRef,
    items: [
      { name: 'edit', text: t('Edit'), onClick: actions.edit },
      ...dateActions,
      {
        name: 'restart',
        text: t('Restart'),
        onClick: () => void actions.restart(),
        hidden: !schedule.completed,
      },
      {
        name: 'complete',
        text: t('Complete'),
        onClick: () => void actions.complete(),
        hidden: schedule.completed,
      },
      {
        name: 'delete',
        text: t('Delete'),
        onClick: () => void actions.remove(),
      },
    ],
  });

  return (
    <Button
      ref={buttonRef}
      variant="bare"
      aria-label={t('More for {{name}}', { name })}
      style={
        isNarrowWidth
          ? { width: styles.mobileMinHeight, height: styles.mobileMinHeight }
          : undefined
      }
      onPress={() => {
        const rect = buttonRef.current?.getBoundingClientRect();
        rowRef.current?.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            clientX: rect?.left ?? 0,
            clientY: rect?.bottom ?? 0,
          }),
        );
      }}
    >
      <SvgDotsHorizontalTriple width={15} height={15} />
    </Button>
  );
}
