import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  WatchlistItem,
  WatchlistItemChange,
  WatchlistTargetDirection,
} from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { OptionTabs } from './OptionTabs';
import { PlanOrderButton } from './PlanOrderButton';
import { decimalOfMoney } from './watchlistText';

const noteClass = css({
  width: '100%',
  minHeight: 64,
  resize: 'vertical',
  fontFamily: 'inherit',
  fontSize: 13,
  lineHeight: 1.4,
  padding: '8px 10px',
  borderRadius: 6,
  border: `1px solid ${theme.formInputBorder}`,
  backgroundColor: theme.tableBackground,
  color: theme.tableText,
  '::placeholder': { color: theme.pageTextSubdued },
});

type WatchlistItemEditorProps = {
  item: WatchlistItem;
  onSave: (change: WatchlistItemChange) => void;
  onRemove: () => void;
  onCancel: () => void;
};

/** An item's note or thesis and its target price, and the way to remove it. */
export function WatchlistItemEditor({
  item,
  onSave,
  onRemove,
  onCancel,
}: WatchlistItemEditorProps) {
  const { t } = useTranslation();
  const [note, setNote] = useState(item.note ?? '');
  const [direction, setDirection] = useState<WatchlistTargetDirection | 'none'>(
    item.target?.direction ?? 'none',
  );
  const [price, setPrice] = useState(
    item.target ? decimalOfMoney(item.target.price) : '',
  );
  const hasTarget = direction !== 'none' && price.trim() !== '';

  function save() {
    onSave({
      note: note.trim() || null,
      target:
        direction !== 'none' && hasTarget
          ? { direction, price: price.trim() }
          : null,
    });
  }

  return (
    <View
      role="group"
      aria-label={t('Edit {{symbol}}', { symbol: item.symbol })}
      style={{ gap: 10, padding: '10px 0', maxWidth: 560 }}
    >
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Note or thesis</Trans>
        </span>
        <textarea
          className={noteClass}
          value={note}
          maxLength={2000}
          rows={3}
          placeholder={t('Why you are watching it')}
          onChange={event => setNote(event.target.value)}
        />
      </label>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          gap: 8,
        }}
      >
        <View style={{ gap: 4 }}>
          <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            <Trans>Target price</Trans>
          </span>
          <OptionTabs
            label={t('Target')}
            value={direction}
            onChange={setDirection}
            options={[
              { value: 'none', label: t('No target') },
              { value: 'below', label: t('Falls to') },
              { value: 'above', label: t('Rises to') },
            ]}
          />
        </View>
        {direction !== 'none' && (
          <Input
            aria-label={t('Target price')}
            inputMode="decimal"
            placeholder="0.00"
            value={price}
            onChangeValue={setPrice}
            onEnter={save}
            style={{ width: 120 }}
          />
        )}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button variant="primary" onPress={save}>
          <Trans>Save</Trans>
        </Button>
        <Button onPress={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
        <PlanOrderButton
          symbol={item.symbol}
          assetType={item.assetType}
          watchlistItemId={item.id}
          isBare
        />
        <View style={{ flex: 1 }} />
        <Button variant="bare" onPress={onRemove}>
          <Trans>Remove from this list</Trans>
        </Button>
      </View>
    </View>
  );
}
