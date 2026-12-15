import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Checkbox } from '#components/forms';

import { canMakeBackupKey, makeBackupKey } from './serverBackupKey';
import type { BackupKey } from './serverBackupKey';
import { backupReasonText } from './serverBackupReasons';

type ServerBackupKeyStepProps = {
  /** Sends the public key; resolves to an error reason, or null when saved. */
  onSave: (recipient: string) => Promise<string | null>;
  onCancel: () => void;
  /** This key replaces one already saved. */
  replacing?: boolean;
};

const figure = {
  ...styles.tnum,
  fontFamily: 'var(--font-family-figure)',
  fontSize: 12,
};

/**
 * "Save your backup key": the key is made here, shown once, and only its
 * public half is sent. Closing the step drops the key; nothing keeps it.
 */
export function ServerBackupKeyStep({
  onSave,
  onCancel,
  replacing = false,
}: ServerBackupKeyStepProps) {
  const { t } = useTranslation();
  const secure = canMakeBackupKey();
  const [key, setKey] = useState<BackupKey | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Each try at making the key; a failed one can be tried again.
  const [attempt, setAttempt] = useState(0);
  const [makeFailed, setMakeFailed] = useState(false);

  useEffect(() => {
    if (!secure) return;
    let current = true;
    setMakeFailed(false);
    makeBackupKey().then(
      made => {
        if (current) setKey(made);
      },
      () => {
        if (current) setMakeFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [secure, attempt]);

  const panel = {
    gap: 12,
    padding: 16,
    border: `1px solid ${theme.tableBorder}`,
    borderRadius: 6,
    backgroundColor: theme.tableBackground,
  };

  if (!secure) {
    return (
      <View style={panel}>
        <Text role="alert" style={{ color: theme.brand }}>
          <Trans>
            Open Big Money over HTTPS or in the desktop app to set up backups.
          </Trans>
        </Text>
        <Text style={{ color: theme.pageTextSubdued }}>
          <Trans>
            Over plain HTTP, the page that makes the key could be changed on its
            way to you, so the key is never made here.
          </Trans>
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <Button variant="bare" onPress={onCancel}>
            <Trans>Close</Trans>
          </Button>
        </View>
      </View>
    );
  }

  async function save() {
    if (!key) return;
    setBusy(true);
    setError(null);
    const reason = await onSave(key.recipient);
    setBusy(false);
    if (reason) setError(reason);
  }

  return (
    <View style={panel}>
      <Text style={{ fontWeight: 500 }}>
        <Trans>Save your backup key</Trans>
      </Text>
      <Text style={{ color: theme.pageTextSubdued, lineHeight: 1.5 }}>
        <Trans>
          This key opens your backups. Without it nobody can open them, you
          included. Save it in your password manager and keep a printed copy
          somewhere safe. It is shown only now: the server gets only its public
          key.
        </Trans>
      </Text>
      {makeFailed && (
        <View style={{ gap: 8, alignItems: 'flex-start' }}>
          <Text role="alert" style={{ color: theme.errorText }}>
            <Trans>
              The key could not be made in this browser. Nothing was sent to the
              server.
            </Trans>
          </Text>
          <Button onPress={() => setAttempt(attempt + 1)}>
            <Trans>Try again</Trans>
          </Button>
        </View>
      )}
      <textarea
        aria-label={t('Backup key')}
        readOnly
        rows={3}
        value={key?.fileText ?? ''}
        spellCheck={false}
        style={{
          ...figure,
          resize: 'none',
          padding: 5,
          borderRadius: 6,
          border: `1px solid ${theme.formInputBorder}`,
          backgroundColor: theme.formInputBackground,
          color: theme.formInputText,
        }}
      />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Button
          isDisabled={!key}
          onPress={() => {
            if (key) void navigator.clipboard.writeText(key.fileText);
          }}
        >
          <Trans>Copy</Trans>
        </Button>
        <Button
          isDisabled={!key}
          onPress={() => {
            if (key) {
              void window.Actual.saveFile(
                key.fileText,
                'big-money-backup-key.txt',
                t('Save backup key'),
              );
            }
          }}
        >
          <Trans>Download key file</Trans>
        </Button>
      </View>
      <label
        style={{ display: 'flex', alignItems: 'center', cursor: 'pointer' }}
      >
        <Checkbox
          checked={saved}
          onChange={event => setSaved(event.target.checked)}
        />
        <Text>
          <Trans>I saved this key somewhere other than this server.</Trans>
        </Text>
      </label>
      {error && (
        <Text role="alert" style={{ color: theme.errorText }}>
          {t('The key could not be saved. {{reason}}', {
            reason: backupReasonText(t, error),
          })}
        </Text>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          variant="primary"
          isDisabled={!key || !saved || busy}
          onPress={() => void save()}
        >
          {replacing ? (
            <Trans>Use the new key</Trans>
          ) : (
            <Trans>Turn on backups</Trans>
          )}
        </Button>
        <Button variant="bare" onPress={onCancel}>
          <Trans>Cancel</Trans>
        </Button>
      </View>
    </View>
  );
}
