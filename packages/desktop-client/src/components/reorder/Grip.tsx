import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { css, cx } from '@emotion/css';

import { GripIcon } from './GripIcon';
import type { GripProps } from './useReorder';

const gripClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 0,
  border: 0,
  background: 'none',
  color: theme.pageTextSubdued,
  cursor: 'grab',
  // A finger on it drags; it does not scroll the page.
  touchAction: 'none',
  '&:active': { cursor: 'grabbing' },
  '&:focus-visible': {
    outline: `2px solid ${theme.formInputBorderSelected}`,
    borderRadius: 2,
  },
});
// Shown with the pointer on the row, or the keyboard on the grip. A screen
// with no pointer to hover with shows it always.
const quietClass = css({
  '@media (hover: hover)': {
    opacity: 0,
    '[data-reorder-id]:hover > &, tr:hover > th > &, &:focus-visible, &:active':
      { opacity: 1 },
  },
});

type Props = {
  grip: GripProps;
  /** What it moves. */
  name: string;
  /** Always there, not only under the pointer. */
  isAlwaysShown?: boolean;
  style?: CSSProperties;
};

/** What a row is dragged by. The arrow keys move it one place. */
export function Grip({ grip, name, isAlwaysShown = false, style }: Props) {
  const { t } = useTranslation();
  const { position, count, onPointerDown, onKeyDown } = grip;
  // Alone, it has nowhere to go.
  if (count < 2) return null;
  return (
    <button
      type="button"
      aria-label={t('Move {{name}}, {{position}} of {{count}}', {
        name,
        position,
        count,
      })}
      title={t('Drag to move')}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className={cx(gripClass, !isAlwaysShown && quietClass)}
      style={style}
    >
      <GripIcon />
    </button>
  );
}
