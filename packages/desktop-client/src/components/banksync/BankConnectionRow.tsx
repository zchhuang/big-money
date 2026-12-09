import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { BankConnectionEntity } from '@actual-app/core/types/models';

import { connectionStatus, formatAge, needsSignIn } from './connectionStatus';
import type { StatusTone } from './connectionStatus';

const toneColor: Record<StatusTone, string> = {
  ok: theme.noticeText,
  quiet: theme.pageTextSubdued,
  attention: theme.warningText,
  error: theme.errorText,
};

const figure = {
  ...styles.tnum,
  fontFamily: 'var(--font-family-figure)',
  fontSize: 12,
};

type BankConnectionRowProps = {
  connection: BankConnectionEntity;
  isFirst: boolean;
  now: number;
  isLinking: boolean;
  onReconnect: () => void;
  onRefresh: () => void;
  onDisconnect: () => void;
};

export function BankConnectionRow({
  connection,
  isFirst,
  now,
  isLinking,
  onReconnect,
  onRefresh,
  onDisconnect,
}: BankConnectionRowProps) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const { health, institution } = connection;
  const status = connectionStatus(t, health, now);
  const failing = health.state === 'action_needed';
  const name = institution.name ?? t('Bank connection');

  return (
    <View
      role="listitem"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
        padding: '12px 16px',
        borderTop: isFirst ? undefined : `1px solid ${theme.tableBorder}`,
      }}
    >
      <View style={{ flex: '1 1 220px', gap: 2, minWidth: 0 }}>
        <Text style={{ fontWeight: 600, color: theme.pageText }}>{name}</Text>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {failing && health.message
            ? health.message
            : t('Plaid · refreshes every 6 hours')}
        </Text>
      </View>

      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text
          role="status"
          style={{ ...figure, color: toneColor[status.tone] }}
        >
          {status.label}
        </Text>
        {status.tone !== 'ok' && health.lastSuccessAt && (
          <Text style={{ ...figure, color: theme.pageTextSubdued }}>
            {t('last ok {{age}} ago', {
              age: formatAge(health.lastSuccessAt, now),
            })}
          </Text>
        )}
      </View>

      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
        {confirming ? (
          <>
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              <Trans>Disconnect and stop collecting?</Trans>
            </Text>
            <Button variant="bare" onPress={() => setConfirming(false)}>
              <Trans>Keep</Trans>
            </Button>
            <Button
              variant="normal"
              style={{ color: theme.errorText }}
              onPress={() => {
                setConfirming(false);
                onDisconnect();
              }}
            >
              <Trans>Disconnect</Trans>
            </Button>
          </>
        ) : (
          <>
            {failing && needsSignIn(health.action) && (
              <Button
                variant="normal"
                isDisabled={isLinking}
                onPress={onReconnect}
              >
                <Trans>Reconnect</Trans>
              </Button>
            )}
            <Button
              variant="bare"
              isDisabled={health.state === 'refreshing'}
              onPress={onRefresh}
            >
              <Trans>Refresh now</Trans>
            </Button>
            <Button variant="bare" onPress={() => setConfirming(true)}>
              <Trans>Disconnect</Trans>
            </Button>
          </>
        )}
      </View>
    </View>
  );
}
