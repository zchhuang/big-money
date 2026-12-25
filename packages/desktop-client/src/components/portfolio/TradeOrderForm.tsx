import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { Select } from '@actual-app/components/select';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  TradeOrderHandStatus,
  TradeOrderSide,
  TradeOrderTimeInForce,
  TradeOrderType,
} from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { OptionTabs } from './OptionTabs';
import { TradeOrderField } from './TradeOrderField';
import { pricesFor } from './tradeOrderFields';
import type { TradeOrderFields } from './tradeOrderFields';
import {
  sideLabel,
  statusLabel,
  timeInForceLabel,
  typeLabel,
} from './tradeOrderText';

const textClass = css({
  width: '100%',
  minHeight: 56,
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

const row = {
  flexDirection: 'row',
  flexWrap: 'wrap',
  alignItems: 'flex-end',
  gap: 12,
} as const;

const SIDES: readonly TradeOrderSide[] = [
  'buy',
  'sell',
  'sell-short',
  'buy-to-cover',
];
const TYPES: readonly TradeOrderType[] = [
  'market',
  'limit',
  'stop',
  'stop-limit',
  'trailing-stop',
];
const TIMES: readonly TradeOrderTimeInForce['kind'][] = [
  'day',
  'gtc',
  'good-till',
];
const STATUSES: readonly TradeOrderHandStatus[] = [
  'planned',
  'placed',
  'cancelled',
  'rejected',
];

type TradeOrderFormProps = {
  initial: TradeOrderFields;
  /** The investment accounts an order can be for. */
  accounts: ReadonlyArray<{ id: string; name: string }>;
  isNew: boolean;
  /** The server's refusal, in a sentence. */
  error: string | null;
  onSave: (fields: TradeOrderFields) => void;
  onCancel: () => void;
  onRemove?: () => void;
};

/**
 * An order as the user placed it, or plans to, at their broker: what, how
 * much, at what price, for how long, and why. Big Money places nothing.
 */
export function TradeOrderForm({
  initial,
  accounts,
  isNew,
  error,
  onSave,
  onCancel,
  onRemove,
}: TradeOrderFormProps) {
  const { t } = useTranslation();
  const [fields, setFields] = useState(initial);
  const set = <Key extends keyof TradeOrderFields>(
    key: Key,
    value: TradeOrderFields[Key],
  ) => setFields(current => ({ ...current, [key]: value }));
  const { hasLimit, hasStop, hasTrail } = pricesFor(fields.type);
  const canSave =
    fields.accountId !== '' &&
    fields.symbol.trim() !== '' &&
    (fields.sizeKind === 'shares' ? fields.quantity : fields.amount).trim() !==
      '';
  const save = () => {
    if (canSave) onSave(fields);
  };
  const isAccountGone =
    fields.accountId !== '' &&
    !accounts.some(entry => entry.id === fields.accountId);

  return (
    <View
      role="form"
      aria-label={
        isNew
          ? t('Plan an order')
          : t('Edit the {{symbol}} order', { symbol: initial.symbol })
      }
      style={{
        gap: 14,
        padding: 16,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        maxWidth: 720,
      }}
    >
      <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        <Trans>
          Log what you place at your broker. Big Money never places an order.
        </Trans>
      </span>
      <View style={row}>
        <TradeOrderField
          caption={t('Account')}
          htmlFor={accounts.length > 0 ? 'trade-order-account' : undefined}
        >
          {accounts.length > 0 ? (
            <Select
              id="trade-order-account"
              value={fields.accountId}
              defaultLabel={
                isAccountGone
                  ? t('An account no longer linked')
                  : t('Choose an account')
              }
              onChange={value => set('accountId', value)}
              options={accounts.map(
                account => [account.id, account.name] as const,
              )}
              style={{ minWidth: 180 }}
            />
          ) : (
            <span style={{ color: theme.pageTextSubdued }}>
              <Trans>Link an investment account first.</Trans>
            </span>
          )}
        </TradeOrderField>
        <TradeOrderField caption={t('Ticker')}>
          <Input
            aria-label={t('Ticker')}
            value={fields.symbol}
            maxLength={12}
            placeholder="VTI"
            onChangeValue={value => {
              setFields(current => ({
                ...current,
                symbol: value.toUpperCase(),
                // Typed in: market data has not said what it is.
                assetType: null,
              }));
            }}
            style={{ width: 110, textTransform: 'uppercase' }}
          />
        </TradeOrderField>
      </View>
      <TradeOrderField caption={t('Side')}>
        <OptionTabs
          label={t('Side')}
          value={fields.side}
          onChange={value => set('side', value)}
          options={SIDES.map(value => ({ value, label: sideLabel(t, value) }))}
        />
      </TradeOrderField>
      <View style={row}>
        <TradeOrderField caption={t('How much')}>
          <OptionTabs
            label={t('How much')}
            value={fields.sizeKind}
            onChange={value => set('sizeKind', value)}
            options={[
              { value: 'shares', label: t('Shares') },
              { value: 'amount', label: t('Dollars') },
            ]}
          />
        </TradeOrderField>
        {fields.sizeKind === 'shares' ? (
          <Input
            aria-label={t('Shares')}
            inputMode="decimal"
            placeholder="10"
            value={fields.quantity}
            onChangeValue={value => set('quantity', value)}
            onEnter={save}
            style={{ width: 120 }}
          />
        ) : (
          <Input
            aria-label={t('Dollar amount')}
            inputMode="decimal"
            placeholder="500.00"
            value={fields.amount}
            onChangeValue={value => set('amount', value)}
            onEnter={save}
            style={{ width: 120 }}
          />
        )}
      </View>
      <TradeOrderField caption={t('Order type')}>
        <OptionTabs
          label={t('Order type')}
          value={fields.type}
          onChange={value => set('type', value)}
          options={TYPES.map(value => ({ value, label: typeLabel(t, value) }))}
        />
      </TradeOrderField>
      {(hasLimit || hasStop || hasTrail) && (
        <View style={row}>
          {hasStop && (
            <TradeOrderField caption={t('Stop price')}>
              <Input
                aria-label={t('Stop price')}
                inputMode="decimal"
                placeholder="0.00"
                value={fields.stopPrice}
                onChangeValue={value => set('stopPrice', value)}
                style={{ width: 120 }}
              />
            </TradeOrderField>
          )}
          {hasLimit && (
            <TradeOrderField caption={t('Limit price')}>
              <Input
                aria-label={t('Limit price')}
                inputMode="decimal"
                placeholder="0.00"
                value={fields.limitPrice}
                onChangeValue={value => set('limitPrice', value)}
                style={{ width: 120 }}
              />
            </TradeOrderField>
          )}
          {hasTrail && (
            <>
              <TradeOrderField caption={t('Trail by')}>
                <OptionTabs
                  label={t('Trail by')}
                  value={fields.trailKind}
                  onChange={value => set('trailKind', value)}
                  options={[
                    { value: 'percent', label: t('Percent') },
                    { value: 'amount', label: t('Dollars') },
                  ]}
                />
              </TradeOrderField>
              <Input
                aria-label={t('Trail')}
                inputMode="decimal"
                placeholder={fields.trailKind === 'percent' ? '5' : '2.00'}
                value={fields.trail}
                onChangeValue={value => set('trail', value)}
                style={{ width: 100 }}
              />
            </>
          )}
        </View>
      )}
      <View style={row}>
        <TradeOrderField caption={t('Time in force')}>
          <OptionTabs
            label={t('Time in force')}
            value={fields.timeInForce}
            onChange={value => set('timeInForce', value)}
            options={TIMES.map(value => ({
              value,
              label: timeInForceLabel(t, value),
            }))}
          />
        </TradeOrderField>
        {fields.timeInForce === 'good-till' && (
          <Input
            aria-label={t('Good till')}
            type="date"
            value={fields.goodTill}
            onChangeValue={value => set('goodTill', value)}
            style={{ width: 150 }}
          />
        )}
      </View>
      <View style={row}>
        <TradeOrderField caption={t('Status')}>
          <OptionTabs
            label={t('Status')}
            value={fields.status}
            onChange={value => set('status', value)}
            options={STATUSES.map(value => ({
              value,
              label: statusLabel(t, value),
            }))}
          />
        </TradeOrderField>
        {fields.status !== 'planned' && (
          <TradeOrderField caption={t('Placed at (blank for now)')}>
            <Input
              aria-label={t('Placed at')}
              type="datetime-local"
              value={fields.placedAt}
              onChangeValue={value => set('placedAt', value)}
              style={{ width: 200 }}
            />
          </TradeOrderField>
        )}
        <TradeOrderField caption={t('Order number at the broker')}>
          <Input
            aria-label={t('Order number')}
            value={fields.brokerOrderId}
            maxLength={40}
            placeholder={t('If you have it')}
            onChangeValue={value => set('brokerOrderId', value)}
            style={{ width: 160 }}
          />
        </TradeOrderField>
      </View>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Rationale</Trans>
        </span>
        <textarea
          className={textClass}
          value={fields.rationale}
          maxLength={2000}
          rows={2}
          placeholder={t('Why you are making this trade')}
          onChange={event => set('rationale', event.target.value)}
        />
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Notes</Trans>
        </span>
        <textarea
          className={textClass}
          value={fields.notes}
          maxLength={2000}
          rows={2}
          onChange={event => set('notes', event.target.value)}
        />
      </label>
      {error && (
        <span role="alert" style={{ color: theme.errorText }}>
          {error}
        </span>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button variant="primary" onPress={save} isDisabled={!canSave}>
          {isNew ? <Trans>Log the order</Trans> : <Trans>Save</Trans>}
        </Button>
        <Button onPress={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
        <View style={{ flex: 1 }} />
        {onRemove && (
          <Button variant="bare" onPress={onRemove}>
            <Trans>Remove from the log</Trans>
          </Button>
        )}
      </View>
    </View>
  );
}
