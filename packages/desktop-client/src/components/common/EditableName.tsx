import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgPencil1 } from '@actual-app/components/icons/v2';
import { styles } from '@actual-app/components/styles';
import type { CSSProperties } from '@actual-app/components/styles';
import { TextOneLine } from '@actual-app/components/text-one-line';
import { theme } from '@actual-app/components/theme';

import { NameInput } from './NameInput';

type EditableNameProps = {
  name: string;
  /**
   * Saves the new name and resolves once `name` is the new one, or with why
   * it cannot be used.
   */
  onSave: (name: string) => Promise<string | null>;
  style?: CSSProperties;
};

/** A name that is corrected where it stands: press it, type, Enter. */
export function EditableName({ name, onSave, style }: EditableNameProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [isEditing, setIsEditing] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const returnsFocus = useRef(false);

  useEffect(() => {
    if (isEditing || !returnsFocus.current) return;
    returnsFocus.current = false;
    buttonRef.current?.focus();
  }, [isEditing]);

  if (isEditing) {
    return (
      <NameInput
        label={t('New name for {{name}}', {
          name,
          interpolation: { escapeValue: false },
        })}
        defaultName={name}
        onSave={onSave}
        onClose={isLeaving => {
          // With the keyboard, go on from the same place.
          returnsFocus.current = !isLeaving;
          setIsEditing(false);
        }}
      />
    );
  }

  return (
    <Button
      ref={buttonRef}
      variant="bare"
      aria-label={t('Rename {{name}}', {
        name,
        interpolation: { escapeValue: false },
      })}
      onPress={() => setIsEditing(true)}
      style={{
        // The name stays in line with what is above and under it.
        marginLeft: -6,
        padding: '3px 6px',
        gap: 6,
        minWidth: 0,
        maxWidth: '100%',
        justifyContent: 'flex-start',
        minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        ...style,
      }}
    >
      <TextOneLine title={name}>{name}</TextOneLine>
      <SvgPencil1
        width={10}
        height={10}
        style={{ flexShrink: 0, color: theme.pageTextSubdued }}
      />
    </Button>
  );
}
