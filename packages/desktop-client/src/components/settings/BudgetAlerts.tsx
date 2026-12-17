import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Menu } from '@actual-app/components/menu';
import { Select } from '@actual-app/components/select';
import type { SelectOption } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { Toggle } from '@actual-app/components/toggle';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import type { BudgetAlertSettings } from '@actual-app/core/types/models';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { alertQueries, InboxError } from '#components/alerts/queries';
import { useCategories } from '#hooks/useCategories';

import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

const CLOSE_LEVELS = [50, 60, 70, 75, 80, 85, 90, 95];
const OVER_LEVELS = [100, 105, 110, 125, 150];
const NEVER = 'never';

/** A level set elsewhere still shows, in its place. */
function withLevel(levels: readonly number[], level: number | null) {
  return level === null || levels.includes(level)
    ? levels
    : [...levels, level].sort((a, b) => a - b);
}

function toLevel(value: string) {
  return value === NEVER ? null : Number(value);
}

/** When the app says that spending is close to a budget, or over it. */
export function BudgetAlerts() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery(alertQueries.settings());
  const { data: categories } = useCategories();
  const save = useMutation({
    mutationFn: async (change: Partial<BudgetAlertSettings>) => {
      const result = await send('alerts-settings-set', {
        profile: { 'budget.limit': change },
      });
      if ('error' in result) throw new InboxError(result.error);
      // What the new levels find shows at once, not with the next change.
      await send('alerts-budget-report');
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: alertQueries.all() }),
  });

  // A server from before these alerts has no such settings.
  const limits = data?.profile['budget.limit'];
  if (!limits || !categories) return null;

  const percent = (level: number) => t('{{level}}% spent', { level });
  const closeOptions = (level: number | null, never: string) => [
    ...withLevel(CLOSE_LEVELS, level).map((entry): [string, string] => [
      String(entry),
      percent(entry),
    ]),
    [NEVER, never] as [string, string],
  ];
  // One that was deleted, or is another budget's, keeps its level unseen.
  const named = new Map(categories.list.map(entry => [entry.id, entry.name]));
  const own = limits.categories.filter(({ categoryId }) =>
    named.has(categoryId),
  );
  const setOwn = (categoryId: string, close: number | null) =>
    save.mutate({
      categories: limits.categories.map(entry =>
        entry.categoryId === categoryId ? { categoryId, close } : entry,
      ),
    });
  const hasOwn = new Set(own.map(({ categoryId }) => categoryId));
  const toAdd = categories.grouped
    .filter(({ is_income, hidden }) => !is_income && !hidden)
    .flatMap((group): SelectOption[] => {
      const rest = (group.categories ?? []).filter(
        ({ id, hidden }) => !hidden && !hasOwn.has(id),
      );
      return rest.length === 0
        ? []
        : [
            [Menu.label, group.name],
            ...rest.map(({ id, name }): [string, string] => [id, name]),
          ];
    });

  return (
    <SettingsGroup
      anchor="budget-alerts"
      title={t('Budget alerts')}
      description={t(
        'You are told once per category each month, in Alerts and on your phones. Big Money checks only while it is open on one of your devices. With it closed everywhere, you hear the next time you open it.',
      )}
    >
      <SettingsRow
        title={t('Close to the budget')}
        htmlFor="settings-budget-close"
        description={t(
          'Only while spending is ahead of the month: most of it gone on the 10th, not on the 28th. Planned bills and budgets under 25 are left out.',
        )}
        control={
          <Select
            id="settings-budget-close"
            value={limits.close === null ? NEVER : String(limits.close)}
            options={closeOptions(limits.close, t('Never'))}
            onChange={value => save.mutate({ close: toLevel(value) })}
          />
        }
      />
      <SettingsRow
        title={t('Over the budget')}
        htmlFor="settings-budget-over"
        control={
          <Select
            id="settings-budget-over"
            value={limits.over === null ? NEVER : String(limits.over)}
            options={[
              ...withLevel(OVER_LEVELS, limits.over).map(
                (level): [string, string] => [
                  String(level),
                  level === 100
                    ? t('As soon as it is over')
                    : t('{{level}}% over', { level: level - 100 }),
                ],
              ),
              [NEVER, t('Never')],
            ]}
            onChange={value => save.mutate({ over: toLevel(value) })}
          />
        }
      />
      <SettingsRow
        title={t('The month as a whole')}
        description={t(
          'The whole budget too. Scheduled payments still to come count toward going over.',
        )}
        control={
          <Toggle
            id="settings-budget-month"
            aria-label={t('The month as a whole')}
            isOn={limits.month}
            isDisabled={!limits.enabled}
            onToggle={month => save.mutate({ month })}
          />
        }
      />
      <SettingsRow
        title={t('Categories with their own level')}
        htmlFor="settings-budget-category"
        description={t(
          'Choose when one category counts as close, or that it is never told.',
        )}
        control={
          <Select
            id="settings-budget-category"
            value=""
            defaultLabel={t('Add a category')}
            disabled={!limits.enabled || toAdd.length === 0}
            options={toAdd}
            onChange={categoryId =>
              save.mutate({
                categories: [
                  ...limits.categories,
                  { categoryId, close: limits.close ?? 80 },
                ],
              })
            }
          />
        }
      >
        {own.length > 0 && (
          <View
            role="list"
            aria-label={t('Categories with their own level')}
            style={{ gap: spacing.sm }}
          >
            {own.map(({ categoryId, close }) => {
              const name = named.get(categoryId);
              const id = `settings-budget-${categoryId}`;
              return (
                <View
                  key={categoryId}
                  role="listitem"
                  aria-label={name}
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: spacing.sm,
                  }}
                >
                  <label
                    htmlFor={id}
                    style={{
                      ...styles.smallText,
                      flex: '1 1 120px',
                      minWidth: 0,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {name}
                  </label>
                  <Select
                    id={id}
                    value={close === null ? NEVER : String(close)}
                    options={closeOptions(close, t('Never tell'))}
                    onChange={value => setOwn(categoryId, toLevel(value))}
                  />
                  <Button
                    variant="bare"
                    aria-label={t('Remove the level of {{name}}', { name })}
                    onPress={() =>
                      save.mutate({
                        categories: limits.categories.filter(
                          entry => entry.categoryId !== categoryId,
                        ),
                      })
                    }
                  >
                    <Trans>Remove</Trans>
                  </Button>
                </View>
              );
            })}
          </View>
        )}
        {save.isError && (
          <Text
            role="alert"
            style={{ ...styles.smallText, color: theme.errorText }}
          >
            {t('Not saved ({{reason}}).', {
              reason:
                save.error instanceof InboxError
                  ? save.error.reason
                  : t('no answer'),
            })}
          </Text>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
}
