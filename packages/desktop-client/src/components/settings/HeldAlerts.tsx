import { useTranslation } from 'react-i18next';

import { AlertSwitch } from './AlertSwitch';

/** Whether the app says that bank sync holds changes back. */
export function HeldAlerts() {
  const { t } = useTranslation();
  return (
    <AlertSwitch
      type="held.attention"
      report="alerts-held-report"
      anchor="held-alerts"
      title={t('Bank sync alerts')}
      description={t(
        'From your bank connections, in Alerts and on your phones. Like budget alerts, they are checked only while Big Money is open on one of your devices.',
      )}
      label={t('Bank changes held back')}
      labelDescription={t(
        'You are told once when bank sync leaves a change out because you reconciled, split or copied the transaction, or closed its account. Changes that clear by themselves stay quiet.',
      )}
    />
  );
}
