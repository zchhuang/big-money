import { useRef } from 'react';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { evalArithmetic } from '@actual-app/core/shared/arithmetic';
import {
  amountToCurrency,
  currencyToInteger,
} from '@actual-app/core/shared/util';

import { InputCell } from '#components/table';
import { formatSignedAmount } from '#util/formatSignedAmount';

type Direction = 'debit' | 'credit';

type AmountCellProps = {
  debit: string;
  credit: string;
  focusedField: string | undefined;
  width: number;
  /** Not spent or earned: a transfer, a starting balance, a value change. */
  isNeutral: boolean;
  isParent: boolean;
  isPreview: boolean;
  valueStyle: CSSProperties | null;
  style: CSSProperties | null;
  onEdit: (field: Direction) => void;
  onUpdate: (field: Direction, value: string) => void;
};

/**
 * The amount with its sign. Money out and money in stay two fields to type in,
 * one shown at a time: Tab goes from one to the other, and so does the word in
 * front of the one being edited.
 */
export function AmountCell({
  debit,
  credit,
  focusedField,
  width,
  isNeutral,
  isParent,
  isPreview,
  valueStyle,
  style,
  onEdit,
  onUpdate,
}: AmountCellProps) {
  const { t } = useTranslation();
  const isEditing = focusedField === 'debit' || focusedField === 'credit';
  const field: Direction = isEditing
    ? focusedField
    : credit !== ''
      ? 'credit'
      : 'debit';
  const saved = field === 'debit' ? debit : credit;
  const inputRef = useRef<HTMLInputElement>(null);
  const value =
    field === 'debit' && debit === '' && credit === ''
      ? amountToCurrency(0)
      : saved;

  function onFlip() {
    const other = field === 'debit' ? 'credit' : 'debit';
    // What is in the field now, which may not be saved yet.
    const typed = inputRef.current?.value ?? saved;
    if (typed !== '') {
      // A minus sign would turn the amount back to where it came from.
      const isNegative = (evalArithmetic(typed) ?? 0) < 0;
      onUpdate(other, isNegative ? `0-(${typed})` : typed);
    }
    onEdit(other);
  }

  const flipLabel =
    field === 'debit' ? t('Make this money in') : t('Make this money out');

  const color =
    isNeutral || !currencyToInteger(value)
      ? theme.tableText
      : field === 'debit'
        ? theme.numberNegative
        : theme.numberPositive;

  return (
    <View style={{ width, position: 'relative' }}>
      <InputCell
        key={field}
        type="input"
        width="flex"
        name={field}
        exposed={isEditing}
        focused={isEditing}
        value={value}
        formatter={shown => {
          const amount = currencyToInteger(shown) || 0;
          return formatSignedAmount(field === 'debit' ? -amount : amount);
        }}
        valueStyle={{ ...valueStyle, color }}
        textAlign="right"
        onExpose={name => {
          if (!isPreview) onEdit(name === 'credit' ? 'credit' : 'debit');
        }}
        style={{
          ...(isParent && { fontStyle: 'italic' }),
          ...styles.tnum,
          ...style,
        }}
        inputProps={{
          ref: inputRef,
          value,
          'aria-label': field === 'debit' ? t('Money out') : t('Money in'),
          onUpdate: (next: string) => onUpdate(field, next),
          style: { paddingLeft: 30, textAlign: 'right' },
          'data-1p-ignore': true,
        }}
        privacyFilter
      />
      {isEditing && (
        <button
          type="button"
          tabIndex={-1}
          title={flipLabel}
          aria-label={flipLabel}
          // Keeps the field focused, so that the edit does not end.
          onMouseDown={e => e.preventDefault()}
          onClick={onFlip}
          style={{
            position: 'absolute',
            left: 6,
            top: 0,
            bottom: 0,
            zIndex: 1,
            padding: 0,
            border: 0,
            background: 'none',
            color: theme.pageTextSubdued,
            font: 'inherit',
            fontSize: 12,
            textDecoration: 'underline',
            cursor: 'pointer',
          }}
        >
          {field === 'debit' ? t('out') : t('in')}
        </button>
      )}
    </View>
  );
}
