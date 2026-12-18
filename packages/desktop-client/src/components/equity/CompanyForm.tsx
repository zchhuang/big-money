import { useState } from 'react';
import type { FormEvent } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { Select } from '@actual-app/components/select';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { EquityCompanyInput } from '@actual-app/core/types/models';

import { EquityField } from './EquityField';
import { priceBasisLabel } from './equityText';

type Basis = NonNullable<EquityCompanyInput['priceBasis']>;

type CompanyFormProps = {
  initial: EquityCompanyInput | null;
  today: string;
  isWorking: boolean;
  error: string | null;
  onSave: (company: EquityCompanyInput) => void;
  onCancel?: () => void;
};

/**
 * The company and the owner's estimate of a share. The estimate is theirs:
 * the app never suggests one.
 */
export function CompanyForm({
  initial,
  today,
  isWorking,
  error,
  onSave,
  onCancel,
}: CompanyFormProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.name ?? '');
  const [price, setPrice] = useState(initial?.price ?? '');
  const [priceAsOf, setPriceAsOf] = useState(initial?.priceAsOf ?? today);
  const [basis, setBasis] = useState<Basis>(initial?.priceBasis ?? 'fmv-409a');
  const bases: Basis[] = ['fmv-409a', 'preferred', 'estimate'];

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = price.trim().replace(/^\$/, '').replaceAll(',', '');
    onSave(
      trimmed
        ? { name, price: trimmed, priceAsOf, priceBasis: basis }
        : { name, price: null, priceAsOf: null, priceBasis: null },
    );
  }

  return (
    <form onSubmit={submit} aria-label={t('Company and estimate')}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        <EquityField label={t('Company')} width={220}>
          <Input
            value={name}
            onChangeValue={setName}
            placeholder={t('As on your grant')}
            autoFocus={initial === null}
          />
        </EquityField>
        <EquityField
          label={t('Price per share')}
          hint={t('Leave empty until you have one.')}
          width={140}
        >
          <Input
            value={price}
            onChangeValue={setPrice}
            inputMode="decimal"
            placeholder="0.00"
            style={{ textAlign: 'right' }}
          />
        </EquityField>
        <EquityField label={t('Where it comes from')} width={160}>
          <Select
            value={basis}
            onChange={setBasis}
            options={bases.map(value => [value, priceBasisLabel(t, value)])}
            style={{ width: '100%' }}
          />
        </EquityField>
        <EquityField label={t('As of')} width={150}>
          <Input type="date" value={priceAsOf} onChangeValue={setPriceAsOf} />
        </EquityField>
      </View>
      {error && (
        <p role="alert" style={{ color: theme.errorText, margin: '12px 0 0' }}>
          {error}
        </p>
      )}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        <Button variant="primary" type="submit" isDisabled={isWorking}>
          {isWorking ? <Trans>Saving…</Trans> : <Trans>Save</Trans>}
        </Button>
        {onCancel && (
          <Button variant="bare" onPress={onCancel}>
            <Trans>Cancel</Trans>
          </Button>
        )}
      </View>
    </form>
  );
}
