import React from 'react';
import type { CSSProperties } from 'react';

import { css } from '@emotion/css';

import { styles } from './styles';
import { theme } from './theme';
import { View } from './View';

type ToggleProps = {
  id: string;
  isOn: boolean;
  isDisabled?: boolean;
  onToggle?: (isOn: boolean) => void;
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
};

export const Toggle = ({
  id,
  isOn,
  isDisabled = false,
  onToggle,
  className,
  style,
  'aria-label': ariaLabel,
}: ToggleProps) => {
  return (
    <View style={style} className={className}>
      <input
        id={id}
        aria-label={ariaLabel}
        checked={isOn}
        disabled={isDisabled}
        onChange={e => onToggle?.(e.target.checked)}
        className={css({
          height: 0,
          width: 0,
          opacity: 0,
          '&:focus-visible + label': {
            boxShadow: '0 0 0 2px ' + theme.formInputBorderSelected,
          },
        })}
        type="checkbox"
      />
      {/* oxlint-disable-next-line eslint-plugin-jsx-a11y(label-has-associated-control) */}
      <label
        data-toggle-container
        data-on={isOn}
        className={String(
          css({
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            width: '32px',
            height: '16px',
            borderRadius: 6,
            position: 'relative',
            [styles.narrowWidthMedia]: {
              width: styles.mobileMinHeight,
              height: styles.mobileMinHeight,
            },
            '::before': {
              content: '""',
              position: 'absolute',
              width: 32,
              height: 16,
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              borderRadius: 100,
              transition: 'background-color .2s',
              backgroundColor: isOn
                ? theme.checkboxToggleBackgroundSelected
                : theme.checkboxToggleBackground,
            },
          }),
        )}
        htmlFor={id}
      >
        <span
          data-toggle
          data-on={isOn}
          className={css(
            {
              content: '" "',
              position: 'absolute',
              top: '50%',
              left: 'calc(50% - 14px)',
              transform: 'translateY(-50%)',
              width: '12px',
              height: '12px',
              borderRadius: '100px',
              transition: '0.2s',
              backgroundColor: isDisabled
                ? theme.checkboxToggleDisabled
                : theme.pageText,
            },
            isOn && {
              left: 'calc(50% + 2px)',
            },
          )}
        />
      </label>
    </View>
  );
};
