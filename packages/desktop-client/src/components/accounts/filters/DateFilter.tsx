import { useTranslation } from 'react-i18next';

import { Menu } from '@actual-app/components/menu';
import { currentDay } from '@actual-app/core/shared/months';
import type { RuleConditionEntity } from '@actual-app/core/types/models';

import { ConditionText } from '#components/filters/ConditionText';

import { FilterChip } from './FilterChip';
import { datePresets, presetOf } from './quickConditions';
import type { DatePreset } from './quickConditions';

type DateFilterProps = {
  condition: RuleConditionEntity | undefined;
  onChange: (condition: RuleConditionEntity | null) => void;
};

export function DateFilter({ condition, onChange }: DateFilterProps) {
  const { t } = useTranslation();
  const today = currentDay();
  const presets = datePresets(today);
  const labels: Record<DatePreset, string> = {
    'this-month': t('This month'),
    'last-month': t('Last month'),
    'last-30-days': t('Last 30 days'),
    'this-year': t('This year'),
    'last-year': t('Last year'),
  };
  const preset = condition && presetOf(condition, presets);

  return (
    <FilterChip
      name={t('Date')}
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
      editing={condition ?? { field: 'date', op: 'is', value: today }}
      onEdit={onChange}
    >
      {({ close, openEditor }) => (
        <Menu
          items={[
            ...presets.map(({ name }) => ({ name, text: labels[name] })),
            Menu.line,
            { name: 'other' as const, text: t('Other dates…') },
          ]}
          onMenuSelect={name => {
            if (name === 'other') {
              openEditor();
              return;
            }
            close();
            const picked = presets.find(entry => entry.name === name);
            if (picked) onChange(picked.condition);
          }}
        />
      )}
    </FilterChip>
  );
}
