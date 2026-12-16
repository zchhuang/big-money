import React from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { APP_NAME } from '#appName';

import { SettingsRow } from './SettingsRow';

export function Backups() {
  const { t } = useTranslation();
  const BACKUP_FREQUENCY_MINS = 15;
  const MAX_BACKUPS = 10;

  return (
    <SettingsRow
      anchor="backups"
      title={t('Backups')}
      description={
        <Trans values={{ appName: APP_NAME }}>
          Backups are taken every {{ BACKUP_FREQUENCY_MINS }} minutes and stored
          in{' '}
          <span>
            <span>{'{{appName}}'}'s data directory</span>
          </span>
          . {'{{appName}}'} retains a maximum of {{ MAX_BACKUPS }} backups at
          any time.
        </Trans>
      }
    />
  );
}
