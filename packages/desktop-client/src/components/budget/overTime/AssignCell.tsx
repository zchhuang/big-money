import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { useFormat } from '#hooks/useFormat';

import { Amount } from './Amount';
import { useFigureLabel } from './useFigureLabel';

type AssignCellProps = {
  name: string;
  value: number;
  onAssign: (amount: number) => void;
};

/** What a category was given this month; press it to change it. */
export function AssignCell({ name, value, onAssign }: AssignCellProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const labelOf = useFigureLabel();
  const [isEditing, setIsEditing] = useState(false);
  // A key that ends the editing leaves the focus on the figure; a press
  // elsewhere takes it there.
  const [isFocusKept, setIsFocusKept] = useState(false);
  const label = t('Budgeted for {{name}}', { name });

  if (!isEditing) {
    return (
      <Button
        variant="bare"
        autoFocus={isFocusKept}
        aria-label={labelOf(label, value)}
        onPress={() => {
          setIsFocusKept(false);
          setIsEditing(true);
        }}
        style={{
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
          display: 'inline-flex',
          justifyContent: 'flex-end',
          padding: '2px 0 2px 6px',
          borderRadius: 2,
          fontSize: 'inherit',
        }}
      >
        <span style={{ borderBottom: `1px dotted ${theme.pageTextSubdued}` }}>
          <Amount value={value} />
        </span>
      </Button>
    );
  }
  return (
    <Input
      autoFocus
      aria-label={label}
      inputMode="decimal"
      defaultValue={format.forEdit(value)}
      onFocus={event => event.currentTarget.select()}
      onEnter={(_, event) => {
        setIsFocusKept(true);
        event.currentTarget.blur();
      }}
      onEscape={(_, event) => {
        // Leaving the field saves it, so put the old figure back first.
        event.currentTarget.value = format.forEdit(value);
        setIsFocusKept(true);
        event.currentTarget.blur();
      }}
      onUpdate={text => {
        setIsEditing(false);
        // Cents can be hidden, so untouched text is not a new amount.
        if (text === format.forEdit(value)) return;
        const amount = format.fromEdit(text, 0) ?? 0;
        if (amount !== value) onAssign(amount);
      }}
      style={{
        ...styles.tnum,
        width: '100%',
        minWidth: 0,
        padding: '1px 4px',
        textAlign: 'right',
      }}
    />
  );
}
