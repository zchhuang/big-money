import { useTranslation } from 'react-i18next';

import { Menu } from '@actual-app/components/menu';
import type { RuleConditionEntity } from '@actual-app/core/types/models';

import { ConditionText } from '#components/filters/ConditionText';

import { FilterChip } from './FilterChip';
import { amountPresets, presetOf } from './quickConditions';
import type { AmountPreset } from './quickConditions';

type AmountFilterProps = {
  condition: RuleConditionEntity | undefined;
  onChange: (condition: RuleConditionEntity | null) => void;
};

export function AmountFilter({ condition, onChange }: AmountFilterProps) {
  const { t } = useTranslation();
  const labels: Record<AmountPreset, string> = {
    out: t('Money out'),
    in: t('Money in'),
  };
  const preset = condition && presetOf(condition, amountPresets);

  return (
    <FilterChip
      name={t('Amount')}
      value={
        condition ? (
          preset ? (
            labels[preset]
          ) : (
            <ConditionText condition={condition} />
          )
        ) : null
      }
      onClear={() => onChange(null)}
      editing={condition ?? { field: 'amount', op: 'is', value: 0 }}
      onEdit={onChange}
    >
      {({ close, openEditor }) => (
        <Menu
          items={[
            ...amountPresets.map(({ name }) => ({ name, text: labels[name] })),
            Menu.line,
            { name: 'other' as const, text: t('An amount…') },
          ]}
          onMenuSelect={name => {
            if (name === 'other') {
              openEditor();
              return;
            }
            close();
            const picked = amountPresets.find(entry => entry.name === name);
            if (picked) onChange(picked.condition);
          }}
        />
      )}
    </FilterChip>
  );
}
