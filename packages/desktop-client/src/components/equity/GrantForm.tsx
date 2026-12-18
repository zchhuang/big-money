import { useState } from 'react';
import type { FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { Select } from '@actual-app/components/select';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  EquityGrantInput,
  EquityGrantKind,
  EquityVesting,
} from '@actual-app/core/types/models';

import { EquityField } from './EquityField';
import { grantKindLabel } from './equityText';

type GrantFormProps = {
  initial: EquityGrantInput | null;
  today: string;
  isWorking: boolean;
  error: string | null;
  onSave: (grant: EquityGrantInput) => void;
  onCancel: () => void;
};

const KINDS: EquityGrantKind[] = ['option', 'rsu', 'shares'];
const EVERY: Array<EquityVesting['every']> = [1, 3, 6, 12];

/** Whole numbers typed with separators: "4,800" is 4800. */
function wholeNumber(text: string) {
  const digits = text.replaceAll(/[,\s_]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
}

/**
 * One grant as the grant notice states it. Shares owned outright have no
 * schedule unless the owner gives one.
 */
export function GrantForm({
  initial,
  today,
  isWorking,
  error,
  onSave,
  onCancel,
}: GrantFormProps) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<EquityGrantKind>(initial?.kind ?? 'option');
  const [label, setLabel] = useState(initial?.label ?? '');
  const [grantedOn, setGrantedOn] = useState(initial?.grantedOn ?? today);
  const [shares, setShares] = useState(initial ? String(initial.shares) : '');
  const [strike, setStrike] = useState(initial?.strike ?? '');
  const [hasVesting, setHasVesting] = useState(
    initial ? initial.vesting !== null : true,
  );
  const [start, setStart] = useState(initial?.vesting?.start ?? grantedOn);
  const [years, setYears] = useState(
    initial?.vesting ? String(initial.vesting.months / 12) : '4',
  );
  const [cliff, setCliff] = useState(
    initial?.vesting ? String(initial.vesting.cliffMonths) : '12',
  );
  const [every, setEvery] = useState<EquityVesting['every']>(
    initial?.vesting?.every ?? 1,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({
      kind,
      label,
      grantedOn,
      shares: wholeNumber(shares),
      strike:
        kind === 'option'
          ? strike.trim().replace(/^\$/, '').replaceAll(',', '')
          : null,
      vesting: hasVesting
        ? {
            start,
            months: Math.round(Number(years) * 12),
            cliffMonths: wholeNumber(cliff),
            every,
          }
        : null,
    });
  }

  return (
    <form onSubmit={submit} aria-label={t('Grant')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <EquityField label={t('Kind')} width={150}>
          <Select
            value={kind}
            onChange={setKind}
            options={KINDS.map(value => [value, grantKindLabel(t, value)])}
            style={{ width: '100%' }}
          />
        </EquityField>
        <EquityField label={t('Name')} width={180}>
          <Input
            value={label}
            onChangeValue={setLabel}
            placeholder={t('Like "2024 hire"')}
          />
        </EquityField>
        <EquityField label={t('Granted on')} width={150}>
          <Input
            type="date"
            value={grantedOn}
            onChangeValue={day => {
              // Vesting usually starts on the grant date: follow it until the
              // start is set apart.
              if (start === grantedOn) setStart(day);
              setGrantedOn(day);
            }}
          />
        </EquityField>
        <EquityField label={t('Shares')} width={120}>
          <Input
            value={shares}
            onChangeValue={setShares}
            inputMode="numeric"
            style={{ textAlign: 'right' }}
          />
        </EquityField>
        {kind === 'option' && (
          <EquityField label={t('Strike per share')} width={120}>
            <Input
              value={strike}
              onChangeValue={setStrike}
              inputMode="decimal"
              placeholder="0.00"
              style={{ textAlign: 'right' }}
            />
          </EquityField>
        )}
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'flex-end',
          gap: 16,
          marginTop: 16,
        }}
      >
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            minHeight: 28,
          }}
        >
          <input
            type="checkbox"
            checked={hasVesting}
            onChange={event => setHasVesting(event.target.checked)}
            style={{ accentColor: theme.brand }}
          />
          <Trans>Vests over time</Trans>
        </label>
        {hasVesting && (
          <>
            <EquityField label={t('Vesting starts')} width={150}>
              <Input type="date" value={start} onChangeValue={setStart} />
            </EquityField>
            <EquityField label={t('Years')} width={80}>
              <Input
                value={years}
                onChangeValue={setYears}
                inputMode="decimal"
                style={{ textAlign: 'right' }}
              />
            </EquityField>
            <EquityField label={t('Cliff, months')} width={100}>
              <Input
                value={cliff}
                onChangeValue={setCliff}
                inputMode="numeric"
                style={{ textAlign: 'right' }}
              />
            </EquityField>
            <EquityField label={t('Vests every')} width={130}>
              <Select
                value={every}
                onChange={setEvery}
                options={EVERY.map(value => [
                  value,
                  value === 1
                    ? t('month')
                    : value === 12
                      ? t('year')
                      : t('{{count}} months', { count: value }),
                ])}
                style={{ width: '100%' }}
              />
            </EquityField>
          </>
        )}
      </View>
      {error && (
        <p role="alert" style={{ color: theme.errorText, margin: '12px 0 0' }}>
          {error}
        </p>
      )}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        <Button variant="primary" type="submit" isDisabled={isWorking}>
          {isWorking ? <Trans>Saving…</Trans> : <Trans>Save grant</Trans>}
        </Button>
        <Button variant="bare" onPress={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
      </View>
    </form>
  );
}
