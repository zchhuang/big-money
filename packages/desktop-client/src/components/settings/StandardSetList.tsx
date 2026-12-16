import { Trans, useTranslation } from 'react-i18next';

import { STANDARD_SET } from '@actual-app/core/shared/categorization/standard-set';
import type {
  OwnCategory,
  StandardPlan,
} from '@actual-app/core/shared/categorization/standard-set';

import { Checkbox } from '#components/forms';

import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

type StandardSetListProps = {
  plan: StandardPlan;
  own: OwnCategory[];
  onInclude: (key: string, isIncluded: boolean) => void;
};

/** The standard set, each category with what it is made of. */
export function StandardSetList({
  plan,
  own,
  onInclude,
}: StandardSetListProps) {
  const { t } = useTranslation();
  const names = new Map(own.map(category => [category.id, category.name]));
  const entries = new Map(
    plan.groups.flatMap(group =>
      group.entries.map(entry => [entry.category.key, entry]),
    ),
  );

  function madeOf(key: string) {
    const entry = entries.get(key);
    if (!entry) return t('Left out');
    const from = [entry.existingId, ...entry.joining].flatMap(
      id => (id && names.get(id)) || [],
    );
    if (from.length === 0) return t('New');
    if (from.length === 1 && from[0] === entry.category.name) {
      return t('You have it');
    }
    return t('From {{names}}', { names: from.join(', ') });
  }

  return (
    <SettingsGroup
      title={t('The standard set')}
      description={
        <Trans>
          One short list to build on. Clear any you do not want. You can rename
          them later in Budget without losing history.
        </Trans>
      }
    >
      {STANDARD_SET.map(group => (
        <SettingsRow key={group.key} title={group.name}>
          {group.categories.map(category => (
            <SettingsRow
              key={category.key}
              isNested
              htmlFor={`standard-set-${category.key}`}
              title={category.name}
              description={madeOf(category.key)}
              control={
                <Checkbox
                  id={`standard-set-${category.key}`}
                  checked={entries.has(category.key)}
                  onChange={event =>
                    onInclude(category.key, event.currentTarget.checked)
                  }
                  style={{ marginRight: 0 }}
                />
              }
            />
          ))}
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}
