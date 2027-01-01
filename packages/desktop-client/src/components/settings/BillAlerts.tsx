import { useTranslation } from 'react-i18next';

import { AlertSwitch } from './AlertSwitch';

/** Whether the app says that a bill needs the person. */
export function BillAlerts() {
  const { t } = useTranslation();
  return (
    <AlertSwitch
      type="bill.attention"
      report="alerts-bills-report"
      anchor="bill-alerts"
      title={t('Bill alerts')}
      description={t(
        'From your expected payments, in Alerts and on your phones. Bills that will simply get paid stay quiet. Like budget alerts, they are checked only while Big Money is open on one of your devices.',
      )}
      label={t('Bills that need attention')}
      labelDescription={t(
        'You are told up to 3 days ahead when the account a bill is paid from looks too low, and once if no payment has shown up more than 3 days after it was due.',
      )}
    />
  );
}
