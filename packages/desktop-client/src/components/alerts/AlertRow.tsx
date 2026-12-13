import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { AlertEntity } from '@actual-app/core/types/models';

import type { StatusTone } from '#components/banksync/connectionStatus';
import { useNavigate } from '#hooks/useNavigate';

import { describeAlert } from './alertMessages';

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

type AlertRowProps = {
  alert: AlertEntity;
  isFirst: boolean;
  /** Unread when the page opened: marked, though reading it clears it. */
  isNew: boolean;
  now: number;
  isBusy: boolean;
  onDismiss: () => void;
};

/**
 * One alert in Source Health's row grammar: what it is about, what fixes
 * it, and a Mono status at the right in the same words as Bank Sync.
 */
export function AlertRow({
  alert,
  isFirst,
  isNew,
  now,
  isBusy,
  onDismiss,
}: AlertRowProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { isNarrowWidth } = useResponsive();
  const size = isNarrowWidth ? 'extra-large' : undefined;
  const text = describeAlert(t, alert, now, i18n.language);
  const isOpen = alert.state === 'open';
  // Dismissed alerts keep the way to the fix, without Dismiss again: the
  // server has no un-dismiss.
  const canDismiss = isOpen && !alert.isDismissed;
  // Bank Sync fixes a connection; a large charge has nothing to fix there.
  const canOpenBankSync = isOpen && alert.type === 'connection.attention';

  return (
    <View
      role="listitem"
      aria-label={text.title}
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
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
          <Text
            style={{
              fontWeight: 600,
              color: isOpen ? theme.pageText : theme.pageTextSubdued,
            }}
          >
            {text.title}
          </Text>
          {isNew && isOpen && (
            <Text style={{ ...figure, color: theme.warningText }}>
              <Trans>new</Trans>
            </Text>
          )}
        </View>
        {text.hint && (
          <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {text.hint}
          </Text>
        )}
      </View>

      <View
        style={{
          alignItems: isNarrowWidth ? 'flex-start' : 'flex-end',
          gap: 2,
        }}
      >
        <Text style={{ ...figure, color: toneColor[text.status.tone] }}>
          {text.status.label}
        </Text>
        <Text style={{ ...figure, color: theme.pageTextSubdued }}>
          {text.when}
        </Text>
      </View>

      {(canOpenBankSync || canDismiss) && (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 6,
            alignItems: 'center',
          }}
        >
          {/* Only a connection is fixed in Bank Sync: not a backup or a charge. */}
          {canOpenBankSync && (
            <Button
              size={size}
              variant="normal"
              onPress={() =>
                navigate(
                  `/bank-sync?connection=${encodeURIComponent(alert.payload.connectionId)}`,
                )
              }
            >
              <Trans>Open Bank Sync</Trans>
            </Button>
          )}
          {canDismiss && (
            <Button
              size={size}
              variant="bare"
              isDisabled={isBusy}
              onPress={onDismiss}
            >
              <Trans>Dismiss</Trans>
            </Button>
          )}
        </View>
      )}
    </View>
  );
}
