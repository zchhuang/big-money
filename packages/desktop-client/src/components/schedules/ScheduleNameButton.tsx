import type { CSSProperties } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

const nameClass = css({
  display: 'block',
  maxWidth: '100%',
  padding: 0,
  border: 0,
  background: 'none',
  font: 'inherit',
  fontWeight: 500,
  color: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  '&:hover': { textDecoration: 'underline', textUnderlineOffset: 3 },
  '&:focus-visible': {
    outline: `2px solid ${theme.formInputBorderSelected}`,
    outlineOffset: 2,
    borderRadius: 2,
  },
});

type ScheduleNameButtonProps = {
  name: string;
  onEdit: () => void;
  style?: CSSProperties;
};

/** A schedule's name, which opens it. */
export function ScheduleNameButton({
  name,
  onEdit,
  style,
}: ScheduleNameButtonProps) {
  return (
    <button
      type="button"
      title={name}
      className={nameClass}
      style={style}
      onClick={event => {
        // The row opens it too.
        event.stopPropagation();
        onEdit();
      }}
    >
      {name}
    </button>
  );
}
