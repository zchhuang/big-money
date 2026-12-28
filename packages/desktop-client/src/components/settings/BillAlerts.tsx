import { useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { Toggle } from '@actual-app/components/toggle';
import { send } from '@actual-app/core/platform/client/connection';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { alertQueries, InboxError } from '#components/alerts/queries';

import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

/** Whether the app says that a bill needs the person. */
export function BillAlerts() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery(alertQueries.settings());
  const save = useMutation({
    mutationFn: async (enabled: boolean) => {
      const result = await send('alerts-settings-set', {
        profile: { 'bill.attention': { enabled } },
      });
      if ('error' in result) throw new InboxError(result.error);
      // What needs the person now shows at once, not with the next change.
      await send('alerts-bills-report');
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: alertQueries.all() }),
  });

  // A server from before these alerts has no such setting.
  const bills = data?.profile['bill.attention'];
  if (!bills) return null;

  return (
    <SettingsGroup
      anchor="bill-alerts"
      title={t('Bill alerts')}
      description={t(
        'From your expected payments, in Alerts and on your phones. Bills that will simply get paid stay quiet. Like budget alerts, they are checked only while Big Money is open on one of your devices.',
      )}
    >
      <SettingsRow
        title={t('Bills that need attention')}
        description={t(
          'You are told up to 3 days ahead when the account a bill is paid from looks too low, and once if no payment has shown up more than 3 days after it was due.',
        )}
        control={
          <Toggle
            id="settings-bill-alerts"
            aria-label={t('Bills that need attention')}
            isOn={bills.enabled}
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
