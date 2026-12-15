import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import type {
  AlertChannel,
  AlertChannelSecret,
  AlertSettings,
} from '@actual-app/core/types/models';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';

import { alertQueries } from '#components/alerts/queries';
import { formatAge } from '#components/banksync/connectionStatus';

import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

// Phone notifications through the Bark app (W10 M3): add a phone, type the
// key shown once into Bark, send a test push, and choose quiet hours and
// what the lock screen shows. A budget the server does not serve shows
// nothing here.
const NOT_SERVED = new Set(['unauthorized', 'budget-not-synced', 'no-server']);

type Loaded = { channels: AlertChannel[]; settings: AlertSettings } | null;

const phoneQuery = {
  queryKey: [...alertQueries.all(), 'phones'],
  queryFn: async (): Promise<Loaded> => {
    const [channels, settings] = await Promise.all([
      send('alerts-channels-get'),
      send('alerts-settings-get'),
    ]);
    if ('error' in channels || 'error' in settings) {
      const reason =
        'error' in channels
          ? channels.error
          : 'error' in settings
            ? settings.error
            : '';
      if (NOT_SERVED.has(reason) || reason === 'alerts-disabled') return null;
      throw new Error(reason);
    }
    return { channels: channels.data, settings: settings.data };
  },
};

const QUIET_CHOICES = [
  'none',
  '21:00-07:00',
  '22:00-07:00',
  '23:00-07:00',
  '22:00-08:00',
  '23:00-08:00',
] as const;

function quietValue(settings: AlertSettings) {
  const quiet = settings.person.quietHours;
  return quiet ? `${quiet.start}-${quiet.end}` : 'none';
}

function quietLabel(t: TFunction, value: string) {
  if (value === 'none') return t('None');
  const [start, end] = value.split('-');
  return t('{{start}} to {{end}}', { start, end });
}

function stateLabel(t: TFunction, channel: AlertChannel) {
  switch (channel.state) {
    case 'active':
      return { label: t('on'), color: theme.noticeTextLight };
    case 'pending':
      return { label: t('waiting for a test push'), color: theme.warningText };
    default:
      return { label: t('stopped'), color: theme.errorText };
  }
}

function lastDelivery(t: TFunction, channel: AlertChannel, now: number) {
  const last = channel.lastDelivery;
  if (!last) return t('Nothing sent yet.');
  const what = last.kind === 'test' ? t('Test push') : t('Last push');
  const recent = now - Date.parse(last.at) < 60_000;
  const age = formatAge(t, last.at, now);
  switch (last.state) {
    case 'sent':
      return recent
        ? t('{{what}} sent just now.', { what })
        : t('{{what}} sent {{age}} ago.', { what, age });
    case 'suppressed':
      if (last.errorCode === 'BARK_SERVER_OWNER_ONLY') {
        return t(
          '{{what}} not sent: only the server owner can use this Bark server.',
          { what },
        );
      }
      return t('{{what}} not sent: the alert ended first.', { what });
    case 'expired':
      return t('{{what}} dropped: more than a day late.', { what });
    case 'gone':
      return t('{{what}}: Bark no longer knows this phone.', { what });
    default:
      return recent
        ? t('{{what}} failed just now ({{code}}).', {
            what,
            code: last.errorCode ?? '—',
          })
        : t('{{what}} failed {{age}} ago ({{code}}).', {
            what,
            age,
            code: last.errorCode ?? '—',
          });
  }
}

function testResult(t: TFunction, status: string, code: string | null) {
  switch (status) {
    case 'sent':
      return t(
        'Sent. If the phone shows "Decryption Failed", check the key and IV in Bark.',
      );
    case 'gone':
      return t('Bark does not know this phone. Copy its push URL again.');
    default:
      return t('Bark did not take the push ({{code}}). Try again later.', {
        code: code ?? '—',
      });
  }
}

/** The AES key and IV, shown once, with the steps to type them into Bark. */
function KeyPanel({
  secret,
  onClose,
}: {
  secret: AlertChannelSecret;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (name: string, value: string) => {
    void navigator.clipboard.writeText(value).then(
      () => setCopied(name),
      () => setCopied(null),
    );
  };
  const field = (name: string, label: string, value: string) => (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: spacing.sm,
      }}
    >
      <Text style={{ ...styles.smallText, width: 36 }}>{label}</Text>
      <Text
        style={{
          ...styles.smallText,
          fontFamily: 'var(--font-family-figure)',
          color: theme.pageText,
          userSelect: 'all',
          wordBreak: 'break-all',
          flex: '1 1 120px',
          minWidth: 0,
        }}
      >
        {value}
      </Text>
      <Button variant="bare" onPress={() => copy(name, value)}>
        {copied === name ? <Trans>Copied</Trans> : <Trans>Copy</Trans>}
      </Button>
    </View>
  );
  return (
    <View
      role="region"
      aria-label={t('Encryption key for Bark')}
      style={{
        gap: spacing.sm,
        padding: spacing.md,
        border: `1px solid ${theme.warningBorder}`,
        borderRadius: 6,
      }}
    >
      <Text style={{ ...styles.smallText, fontWeight: 600 }}>
        <Trans>Type this into Bark now. It is shown only once.</Trans>
      </Text>
      <ol
        style={{
          ...styles.smallText,
          margin: 0,
          paddingLeft: 18,
          lineHeight: 1.6,
          color: theme.settingsCardTextSubdued,
        }}
      >
        <li>
          <Trans>In Bark, open its encryption settings.</Trans>
        </li>
        <li>
          <Trans>Choose AES256 and mode GCM.</Trans>
        </li>
        <li>
          <Trans>Paste the key and the IV below, then save.</Trans>
        </li>
        <li>
          <Trans>Come back here and send a test push.</Trans>
        </li>
      </ol>
      {field('key', t('Key'), secret.key)}
      {field('iv', t('IV'), secret.iv)}
      <View style={{ flexDirection: 'row' }}>
        <Button onPress={onClose}>
          <Trans>I have typed it into Bark</Trans>
        </Button>
      </View>
    </View>
  );
}

function ChannelRow({
  channel,
  now,
  onSecret,
}: {
  channel: AlertChannel;
  now: number;
  onSecret: (secret: AlertChannelSecret) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: alertQueries.all() });
  const act = useMutation({
    mutationFn: async (action: 'test' | 'key' | 'remove') => {
      if (action === 'test') {
        const result = await send('alerts-channel-test', { id: channel.id });
        setMessage(
          'error' in result
            ? t('Could not send ({{reason}}).', { reason: result.error })
            : testResult(t, result.data.status, result.data.code),
        );
      } else if (action === 'key') {
        const result = await send('alerts-channel-key', { id: channel.id });
        if ('error' in result) {
          setMessage(
            t('Could not make a key ({{reason}}).', { reason: result.error }),
          );
        } else {
          setMessage(null);
          onSecret(result.data);
        }
      } else {
        const result = await send('alerts-channel-remove', { id: channel.id });
        if ('error' in result) {
          setMessage(
            t('Could not remove ({{reason}}).', { reason: result.error }),
          );
        }
      }
    },
    onSettled: refresh,
  });
  const state = stateLabel(t, channel);
  return (
    <View
      role="listitem"
      aria-label={channel.label}
      style={{ gap: spacing.xs, paddingTop: spacing.sm }}
    >
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          gap: spacing.sm,
        }}
      >
        <Text style={{ ...styles.smallText, fontWeight: 600 }}>
          {channel.label}
        </Text>
        <Text
          style={{
            ...styles.smallText,
            fontFamily: 'var(--font-family-figure)',
            color: state.color,
          }}
        >
          {state.label}
        </Text>
      </View>
      <Text
        style={{ ...styles.smallText, color: theme.settingsCardTextSubdued }}
      >
        {lastDelivery(t, channel, now)}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
        <Button isDisabled={act.isPending} onPress={() => act.mutate('test')}>
          <Trans>Send test push</Trans>
        </Button>
        <Button
          variant="bare"
          isDisabled={act.isPending}
          onPress={() => act.mutate('key')}
        >
          <Trans>New key</Trans>
        </Button>
        <Button
          variant="bare"
          isDisabled={act.isPending}
          onPress={() => act.mutate('remove')}
        >
          <Trans>Remove</Trans>
        </Button>
      </View>
      {message && (
        <Text
          role="status"
          style={{ ...styles.smallText, color: theme.pageText }}
        >
          {message}
        </Text>
      )}
    </View>
  );
}

function AddPhone({
  onSecret,
}: {
  onSecret: (secret: AlertChannelSecret) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: async () => {
      const result = await send('alerts-channel-add', {
        target: target.trim(),
        label: label.trim() || t('iPhone'),
        // Where a tap on a push opens Big Money again.
        appUrl: window.location.origin,
      });
      if ('error' in result) {
        setError(
          result.error === 'invalid-bark-target'
            ? t(
                'Paste the push URL Bark shows (https://…/your key), or just the key.',
              )
            : result.error === 'bark-server-owner-only'
              ? t(
                  "Only the server owner can use a Bark server other than api.day.app. Use the push URL from Bark's default server.",
                )
              : t('Could not add the phone ({{reason}}).', {
                  reason: result.error,
                }),
        );
        return;
      }
      setError(null);
      setTarget('');
      setLabel('');
      onSecret(result.data.secret);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: alertQueries.all() }),
  });
  return (
    <View style={{ gap: spacing.xs }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
        <Input
          aria-label={t('Bark push URL')}
          placeholder={t('Bark push URL or key')}
          value={target}
          onChangeValue={setTarget}
          style={{ flex: '2 1 220px' }}
        />
        <Input
          aria-label={t('Phone name')}
          placeholder={t('Name (iPhone)')}
          value={label}
          onChangeValue={setLabel}
          style={{ flex: '1 1 120px' }}
        />
        <Button
          variant="primary"
          isDisabled={!target.trim() || add.isPending}
          onPress={() => add.mutate()}
        >
          <Trans>Add phone</Trans>
        </Button>
      </View>
      {error && (
        <Text
          role="alert"
          style={{ ...styles.smallText, color: theme.errorText }}
        >
          {error}
        </Text>
      )}
    </View>
  );
}

export function PhoneNotifications() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data } = useQuery(phoneQuery);
  const [secret, setSecret] = useState<AlertChannelSecret | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Ages of the last push, as of when the page opened or last reloaded.
  const [now] = useState(() => Date.now());
  const save = useMutation({
    mutationFn: async (
      person: Partial<AlertSettings['person']>,
    ): Promise<void> => {
      const result = await send('alerts-settings-set', { person });
      setSaveError('error' in result ? result.error : null);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: alertQueries.all() }),
  });

  if (!data) return null;
  const { channels, settings } = data;
  const timezone =
    settings.person.timezone ??
    new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const current = quietValue(settings);
  const choices: string[] = QUIET_CHOICES.includes(
    current as (typeof QUIET_CHOICES)[number],
  )
    ? [...QUIET_CHOICES]
    : [...QUIET_CHOICES, current];

  return (
    <SettingsGroup
      title={t('Phone notifications')}
      description={t(
        'Alerts reach your iPhone through the Bark app, encrypted end to end. Bank connection alerts always come; the rest follow the alert settings.',
      )}
    >
      <SettingsRow
        title={t('Phones')}
        description={t(
          'Install Bark from the App Store, copy its push URL, and add it here.',
        )}
      >
        {secret && <KeyPanel secret={secret} onClose={() => setSecret(null)} />}
        {channels.length > 0 && (
          <View role="list" aria-label={t('Phones')}>
            {channels.map(channel => (
              <ChannelRow
                key={channel.id}
                channel={channel}
                now={now}
                onSecret={setSecret}
              />
            ))}
          </View>
        )}
        <AddPhone onSecret={setSecret} />
      </SettingsRow>
      <SettingsRow
        title={t('Quiet hours')}
        htmlFor="settings-quiet-hours"
        description={t(
          'Pushes wait until quiet hours end, then arrive together. In {{timezone}}.',
          { timezone },
        )}
        control={
          <Select
            id="settings-quiet-hours"
            value={current}
            options={choices.map(value => [value, quietLabel(t, value)])}
            onChange={value => {
              const [start, end] = value.split('-');
              save.mutate({
                quietHours: value === 'none' ? null : { start, end },
                timezone,
              });
            }}
          />
        }
      />
      <SettingsRow
        title={t('Lock screen')}
        htmlFor="settings-lock-screen"
        description={t(
          'Details show amounts and merchants on the lock screen. Generic text says only what kind of alert it is.',
        )}
        control={
          <Select
            id="settings-lock-screen"
            value={settings.person.lockScreen}
            options={[
              ['detailed', t('Show details')],
              ['generic', t('Generic text')],
            ]}
            onChange={lockScreen => save.mutate({ lockScreen })}
          />
        }
      >
        {saveError && (
          <Text
            role="alert"
            style={{ ...styles.smallText, color: theme.errorText }}
          >
            {t('Not saved ({{reason}}).', { reason: saveError })}
          </Text>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
}
