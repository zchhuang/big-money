import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { AutomaticUpdates } from '#components/banksync/AutomaticUpdates';
import { BankConnections } from '#components/banksync/BankConnections';
import { ManualAccountActions } from '#components/banksync/ManualAccountActions';
import { MobilePageHeader, Page } from '#components/Page';
import { SettingsBackButton } from '#components/settings/SettingsBackButton';

/** Connections on a phone: the same Plaid list and secondary way in. */
export function MobileConnectionsPage() {
  // Set when an alert opens Connections on one of them.
  const [searchParams] = useSearchParams();
  const focusConnection = searchParams.get('connection');
  const { t } = useTranslation();

  return (
    <Page
      header={
        <MobilePageHeader
          title={t('Connections')}
          leftContent={<SettingsBackButton />}
        />
      }
      padding={0}
    >
      <BankConnections
        style={{ padding: '15px 15px 0', flexShrink: 0 }}
        focusConnection={focusConnection}
      />
      <AutomaticUpdates style={{ padding: '32px 15px 0', flexShrink: 0 }} />
      <ManualAccountActions style={{ padding: '32px 15px 15px' }} />
    </Page>
  );
}
