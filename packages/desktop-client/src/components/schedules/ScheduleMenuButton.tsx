import { useRef } from 'react';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgDotsHorizontalTriple } from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import type { ScheduleEntity } from '@actual-app/core/types/models';

import { useContextMenu } from '#hooks/useContextMenu';

import { useScheduleActions } from './useScheduleActions';

type ScheduleMenuButtonProps = {
  schedule: ScheduleEntity;
  name: string;
  /** Right-clicking anywhere on it opens the same menu. */
  rowRef: RefObject<HTMLElement | null>;
};

/** Every action on a schedule, behind one button and a right-click. */
export function ScheduleMenuButton({
  schedule,
  name,
  rowRef,
}: ScheduleMenuButtonProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const actions = useScheduleActions(schedule);

  useContextMenu({
    triggerRef: rowRef,
    items: [
      { name: 'edit', text: t('Edit'), onClick: actions.edit },
      {
        name: 'post-transaction',
        text: t('Post transaction'),
        onClick: () => void actions.post(),
      },
      {
        name: 'post-transaction-today',
        text: t('Post transaction today'),
        onClick: () => void actions.postToday(),
      },
      {
        name: 'restart',
        text: t('Restart'),
        onClick: () => void actions.restart(),
        hidden: !schedule.completed,
      },
      {
        name: 'skip',
        text: t('Skip next scheduled date'),
        onClick: () => void actions.skip(),
        hidden: schedule.completed,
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
