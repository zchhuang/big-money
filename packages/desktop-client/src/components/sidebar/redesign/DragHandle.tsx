import { Button } from 'react-aria-components';

import { theme } from '@actual-app/components/theme';
import { radius } from '@actual-app/components/tokens';
import { css } from '@emotion/css';

import { GripIcon } from '#components/reorder/GripIcon';

/** Shows that a row can be dragged, in the margin left of it. */
export function DragHandle() {
  return (
    <Button
      slot="drag"
      className={css({
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        display: 'flex',
        alignItems: 'center',
        padding: 0,
        border: 'none',
        background: 'none',
        color: theme.sidebarTextSubdued,
        cursor: 'grab',
        opacity: 0,
        '[data-hovered] &': { opacity: 1 },
        '&[data-focus-visible]': {
          opacity: 1,
          borderRadius: radius.sm,
          outline: `2px solid ${theme.formInputBorderSelected}`,
          outlineOffset: 1,
        },
      })}
    >
      <GripIcon />
    </Button>
  );
}
