import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Input } from '@actual-app/components/input';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';

import { formatAge } from '#components/banksync/connectionStatus';

import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

const MAX_NAME_LENGTH = 60;

const readKeysQuery = {
  queryKey: ['read-keys'],
  queryFn: async () => {
    const result = await send('subscribe-get-read-keys');
    if ('error' in result) throw new Error(result.error);
    return result.keys;
  },
};

function lastUsed(t: TFunction, at: number | null, now: number) {
  if (at === null) return t('Never used');
  return now - at * 1000 < 60_000
    ? t('Last used just now')
    : t('Last used {{age}} ago', {
        age: formatAge(t, new Date(at * 1000).toISOString(), now),
      });
}

/** A new key, which the server never shows again. */
function NewKey({ value, onClose }: { value: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [isCopied, setIsCopied] = useState(false);
  return (
    <View
      role="region"
      aria-label={t('New read-only key')}
      style={{
        gap: spacing.sm,
        padding: spacing.md,
        border: `1px solid ${theme.warningBorder}`,
        borderRadius: 6,
      }}
    >
      <Text style={{ ...styles.smallText, fontWeight: 600 }}>
        <Trans>Copy this key now. It is shown only once.</Trans>
      </Text>
      <Text
        style={{
          ...styles.smallText,
          fontFamily: 'var(--font-family-code)',
          color: theme.pageText,
          userSelect: 'all',
          wordBreak: 'break-all',
        }}
      >
        {value}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.xs }}>
        <Button
          onPress={() =>
            void navigator.clipboard.writeText(value).then(
              () => setIsCopied(true),
              () => setIsCopied(false),
            )
          }
        >
          {isCopied ? <Trans>Copied</Trans> : <Trans>Copy key</Trans>}
        </Button>
        <Button variant="bare" onPress={onClose}>
          <Trans>Done</Trans>
        </Button>
      </View>
    </View>
  );
}

// Read-only keys for an assistant such as Claude. The server decides what a
// key opens (docs/big-money/ASSISTANT_ACCESS.md).
export function AssistantAccess() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: keys, isError } = useQuery(readKeysQuery);
  const [name, setName] = useState('');
  const [newKey, setNewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Ages as of when the page opened.
  const [now] = useState(() => Date.now());
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: readKeysQuery.queryKey });

  const create = useMutation({
    mutationFn: async () => {
      const result = await send('subscribe-create-read-key', {
        name: name.trim(),
      });
      if ('error' in result) {
        setError(
          result.error === 'too-many-read-keys'
            ? t('You have as many keys as allowed. Remove one first.')
            : t('Could not create the key ({{reason}}).', {
                reason: result.error,
              }),
        );
        return;
      }
      setError(null);
      setName('');
      setNewKey(result.key);
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const result = await send('subscribe-remove-read-key', { id });
      setError(
        'error' in result
          ? t('Could not remove the key ({{reason}}).', {
              reason: result.error,
            })
          : null,
      );
      if (!('error' in result)) setNewKey(null);
    },
    onSettled: refresh,
  });

  return (
    <SettingsGroup
      anchor="assistant-access"
      title={t('Assistant access')}
      description={t(
        'A read-only key lets an assistant such as Claude answer questions about your budget. Whatever it reads is sent to the company that runs it: for Claude, that is Anthropic.',
      )}
    >
      <SettingsRow
        title={t('Read-only keys')}
        description={t(
          'A key can read everything in your budgets, including payees and notes, and what your connected accounts and investments are worth. It cannot change anything, or reach your bank sign-ins and settings. Changing your password ends every key.',
        )}
      >
        {newKey && <NewKey value={newKey} onClose={() => setNewKey(null)} />}
        {keys && keys.length > 0 && (
          <View
            role="list"
            aria-label={t('Read-only keys')}
            style={{ gap: spacing.xs }}
          >
            {keys.map(key => (
              <View
                key={key.id}
                role="listitem"
                aria-label={key.name}
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: `${spacing.xxs}px ${spacing.sm}px`,
                }}
              >
                <View style={{ flex: '1 1 160px', minWidth: 0 }}>
                  <Text
                    style={{
                      ...styles.smallText,
                      fontWeight: 600,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {key.name}
                  </Text>
                  <Text
                    style={{
                      ...styles.smallText,
                      color: theme.settingsCardTextSubdued,
                    }}
                  >
                    {lastUsed(t, key.lastUsedAt, now)}
                  </Text>
                </View>
                <Button
                  variant="bare"
                  aria-label={t('Remove {{name}}', { name: key.name })}
                  isDisabled={remove.isPending}
                  onPress={() => remove.mutate(key.id)}
                >
                  <Trans>Remove</Trans>
                </Button>
              </View>
            ))}
          </View>
        )}
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}
        >
          <Input
            aria-label={t('Key name')}
            placeholder={t('Name, such as Claude on my Mac')}
            maxLength={MAX_NAME_LENGTH}
            value={name}
            onChangeValue={setName}
            style={{ flex: '1 1 220px' }}
          />
          <Button
            isDisabled={!name.trim() || create.isPending}
            onPress={() => create.mutate()}
          >
            <Trans>Create key</Trans>
          </Button>
        </View>
        {(error || isError) && (
          <Text
            role="alert"
            style={{ ...styles.smallText, color: theme.errorText }}
          >
            {error ?? t('Could not load your keys. Try again later.')}
          </Text>
        )}
      </SettingsRow>
    </SettingsGroup>
  );
}
