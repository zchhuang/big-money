import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import type { ServerBackupSettings } from '@actual-app/core/types/models';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { ServerBackupKeyStep } from './ServerBackupKeyStep';
import { backupReasonText } from './serverBackupReasons';
import { SettingsRow } from './SettingsRow';

const QUERY_KEY = ['server-backups'];

const figure = {
  ...styles.tnum,
  fontSize: 12,
};

type Loaded =
  | { kind: 'hidden' }
  | { kind: 'offline' }
  | { kind: 'ready'; settings: ServerBackupSettings };

async function loadSettings(): Promise<Loaded> {
  const result = await send('server-backups-get');
  if ('error' in result) {
    // Only the server owner sees backups; for anyone else the row is not
    // there at all.
    return result.error === 'network-failure'
      ? { kind: 'offline' }
      : { kind: 'hidden' };
  }
  return { kind: 'ready', settings: result.data };
}

/**
 * The server's own backups (W8.2 M2.1), for its owner: on by default, a key
 * made here and saved by the owner, and a switch to turn them off.
 */
export function ServerBackups() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: loadSettings });
  const [makingKey, setMakingKey] = useState(false);
  const [confirmingNewKey, setConfirmingNewKey] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!query.data || query.data.kind === 'hidden') return null;
  if (query.data.kind === 'offline') {
    return (
      <SettingsRow
        anchor="server-backups"
        title={t('Server backups')}
        description={t('Server is offline. Backup settings are unavailable.')}
      />
    );
  }
  const settings = query.data.settings;

  function show(result: { data: ServerBackupSettings } | { error: string }) {
    if ('error' in result) return result.error;
    const next: Loaded = { kind: 'ready', settings: result.data };
    queryClient.setQueryData(QUERY_KEY, next);
    return null;
  }

  async function setEnabled(enabled: boolean) {
    setError(show(await send('server-backups-set-enabled', { enabled })));
  }

  // A key already saved here is replaced only by the owner's confirmed choice.
  const replacing = settings.keyFrom === 'app';

  async function saveKey(recipient: string) {
    const reason = show(
      await send('server-backups-save-key', { recipient, replace: replacing }),
    );
    if (!reason) setMakingKey(false);
    return reason;
  }

  const status =
    settings.state === 'on'
      ? { label: t('on'), color: theme.noticeText }
      : settings.state === 'no-key'
        ? { label: `! ${t('not set up')}`, color: theme.brand }
        : { label: t('off'), color: theme.pageTextSubdued };

  const description =
    settings.state === 'off' ? (
      settings.offBy === 'env' ? (
        <Trans>
          Backups are off on the server (BACKUP=off). Nothing new is backed up.
        </Trans>
      ) : (
        <Trans>
          Backups are off. Nothing new is backed up; backups already made stay
          where they are.
        </Trans>
      )
    ) : settings.state === 'no-key' ? (
      <Trans>
        Backups are on, but need a backup key first. You make it here and keep
        it; the server gets only its public half, so it can write backups but
        never open them.
      </Trans>
    ) : (
      <Trans>
        The server backs up every night and before each upgrade, encrypted to
        your backup key.
      </Trans>
    );

  return (
    <SettingsRow
      anchor="server-backups"
      title={
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
          <Text>
            <Trans>Server backups</Trans>
          </Text>
          <Text style={{ ...figure, color: status.color }}>{status.label}</Text>
        </View>
      }
      description={description}
      control={
        settings.state === 'no-key' && !makingKey ? (
          <Button variant="primary" onPress={() => setMakingKey(true)}>
            <Trans>Make a backup key</Trans>
          </Button>
        ) : settings.state === 'on' ? (
          <Button onPress={() => void setEnabled(false)}>
            <Trans>Turn off</Trans>
          </Button>
        ) : settings.state === 'off' && settings.offBy === 'app' ? (
          <Button onPress={() => void setEnabled(true)}>
            <Trans>Turn on</Trans>
          </Button>
        ) : null
      }
    >
      {settings.state !== 'off' &&
        settings.defaultFolder &&
        !settings.offsite && (
          <Text style={{ color: theme.pageTextSubdued, lineHeight: 1.5 }}>
            <Trans>
              Backups are kept on the server's own disk. That covers a damaged
              database or a bad upgrade, not losing the disk: add an external
              disk or an off-site bucket on the server.
            </Trans>
          </Text>
        )}
      {settings.recipient && settings.state !== 'off' && (
        <View style={{ gap: 4 }}>
          <Text style={{ color: theme.pageTextSubdued }}>
            {settings.keyFrom === 'env' ? (
              <Trans>Public key, set on the server (BACKUP_RECIPIENTS):</Trans>
            ) : (
              <Trans>
                Public key. It must match the "# public key:" line in your saved
                key; if it does not, make a new key below.
              </Trans>
            )}
          </Text>
          <Text
            style={{
              ...figure,
              fontFamily: 'var(--font-family-code)',
              color: theme.pageText,
              wordBreak: 'break-all',
            }}
          >
            {settings.recipient}
          </Text>
        </View>
      )}
      {settings.state === 'on' &&
        settings.keyFrom === 'app' &&
        !makingKey &&
        !confirmingNewKey && (
          <View style={{ flexDirection: 'row' }}>
            <Button onPress={() => setConfirmingNewKey(true)}>
              <Trans>Make a new backup key</Trans>
            </Button>
          </View>
        )}
      {confirmingNewKey && (
        <View style={{ gap: 8 }}>
          <Text style={{ lineHeight: 1.5 }}>
            <Trans>
              Backups made until now still need your current key: keep it. The
              new key opens only backups made after you save it.
            </Trans>
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              onPress={() => {
                setConfirmingNewKey(false);
                setMakingKey(true);
              }}
            >
              <Trans>Make the new key</Trans>
            </Button>
            <Button variant="bare" onPress={() => setConfirmingNewKey(false)}>
              <Trans>Cancel</Trans>
            </Button>
          </View>
        </View>
      )}
      {makingKey && (
        <ServerBackupKeyStep
          onSave={saveKey}
          onCancel={() => setMakingKey(false)}
          replacing={replacing}
        />
      )}
      {error && (
        <Text role="alert" style={{ color: theme.errorText }}>
          {t('The backup setting could not be changed. {{reason}}', {
            reason: backupReasonText(t, error),
          })}
        </Text>
      )}
    </SettingsRow>
  );
}
