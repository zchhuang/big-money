import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { Toggle } from '@actual-app/components/toggle';
import { send } from '@actual-app/core/platform/client/connection';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { alertQueries, InboxError } from '#components/alerts/queries';

import type { SettingsAnchor } from './settingsAnchors';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

type AlertSwitchProps = {
  /** The kind of alert, and the report that finds what it tells. */
  type: 'bill.attention' | 'held.attention';
  report: 'alerts-bills-report' | 'alerts-held-report';
  anchor: SettingsAnchor;
  title: string;
  description: string;
  label: string;
  labelDescription: string;
};

/** A kind of alert that is on or off, with nothing else to choose. */
export function AlertSwitch({
  type,
  report,
  anchor,
  title,
  description,
  label,
  labelDescription,
}: AlertSwitchProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery(alertQueries.settings());
  const save = useMutation({
    mutationFn: async (enabled: boolean) => {
      const result = await send('alerts-settings-set', {
        profile: { [type]: { enabled } },
      });
      if ('error' in result) throw new InboxError(result.error);
      // What needs the person now shows at once, not with the next change.
      await send(report);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: alertQueries.all() }),
  });

  // A server from before these alerts has no such setting.
  const setting = data?.profile[type];
  if (!setting) return null;

  return (
    <SettingsGroup anchor={anchor} title={title} description={description}>
      <SettingsRow
        title={label}
        description={labelDescription}
        control={
          <Toggle
            id={`settings-${anchor}`}
            aria-label={label}
            isOn={setting.enabled}
            isDisabled={save.isPending}
            onToggle={enabled => save.mutate(enabled)}
          />
        }
      >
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
