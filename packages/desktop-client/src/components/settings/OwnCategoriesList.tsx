import { useTranslation } from 'react-i18next';

import { Menu } from '@actual-app/components/menu';
import { Select } from '@actual-app/components/select';
import type { SelectOption } from '@actual-app/components/select';
import { STANDARD_SET } from '@actual-app/core/shared/categorization/standard-set';
import type { OwnCategory } from '@actual-app/core/shared/categorization/standard-set';

import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

const KEEP = '';

type OwnCategoriesListProps = {
  own: OwnCategory[];
  moves: Record<string, string>;
  onMove: (id: string, key: string | null) => void;
};

/** The person's categories, each with the standard one it becomes. */
export function OwnCategoriesList({
  own,
  moves,
  onMove,
}: OwnCategoriesListProps) {
  const { t } = useTranslation();

  function optionsFor(isIncome: boolean): SelectOption[] {
    return [
      [KEEP, t('Keep as it is')],
      ...STANDARD_SET.filter(group => group.isIncome === isIncome).flatMap(
        (group): SelectOption[] => [
          [Menu.label, group.name],
          ...group.categories.map((c): [string, string] => [c.key, c.name]),
        ],
      ),
    ];
  }

  return (
    <SettingsGroup
      anchor="standard-categories"
      title={t('Match the standard set')}
      description={t(
        'Optional: turn your categories into one short, standard list. Choose where each one goes. Nothing changes until you press Apply.',
      )}
    >
      {own.map(category => (
        <SettingsRow
          key={category.id}
          title={category.name}
          description={
            category.isHidden
              ? t('{{group}}, hidden', { group: category.groupName })
              : category.groupName
          }
          htmlFor={`standard-${category.id}`}
          control={
            <Select
              id={`standard-${category.id}`}
              value={moves[category.id] ?? KEEP}
              options={optionsFor(category.isIncome)}
              onChange={key => onMove(category.id, key || null)}
              style={{ width: 190 }}
            />
          }
        />
      ))}
    </SettingsGroup>
  );
}
