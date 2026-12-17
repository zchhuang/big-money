import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { BankConnectionEntity } from '@actual-app/core/types/models';

import {
  connectionHint,
  connectionStatus,
  historyStatus,
  lastSuccess,
  needsSignIn,
  refreshSchedule,
} from './connectionStatus';
import { toneColor } from './toneColor';

const figure = {
  ...styles.tnum,
  fontSize: 12,
};

type BankConnectionRowProps = {
  connection: BankConnectionEntity;
  isFirst: boolean;
  now: number;
  isLinking: boolean;
  onReconnect: () => void;
  onRefresh: () => void;
  onLoadHistory: () => void;
  onAddInvestments: () => void;
  onAllowInvestments: () => void;
  /** Plaid needs the person's consent before investments can be added. */
  needsInvestmentsConsent?: boolean;
  isAddingInvestments?: boolean;
  onDisconnect: () => void;
  /** How many of its bank accounts go to this budget; absent: none shown. */
  accountSummary?: { total: number; inBudget: number; missing: number };
  /**
   * The accounts not in this budget yet and the button that adds them. Given
   * a way to open the accounts, where an existing one is chosen.
   */
  addToBudget?: (openAccounts: () => void) => ReactNode;
  /** Where its bank accounts go, shown under the row when opened. */
  accountsPanel?: ReactNode;
  /** Open the accounts at once, as after connecting a new bank. */
  showAccounts?: boolean;
  /** The connection an alert sent the person to: scrolled to and marked. */
  isTarget?: boolean;
};

export function BankConnectionRow({
  connection,
  isFirst,
  now,
  isLinking,
  onReconnect,
  onRefresh,
  onLoadHistory,
  onAddInvestments,
  onAllowInvestments,
  needsInvestmentsConsent = false,
  isAddingInvestments = false,
  onDisconnect,
  accountSummary,
  addToBudget,
  accountsPanel,
  showAccounts = false,
  isTarget = false,
}: BankConnectionRowProps) {
  const { t, i18n } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isTarget) rowRef.current?.scrollIntoView?.({ block: 'center' });
  }, [isTarget]);
  const [accountsOpen, setAccountsOpen] = useState(showAccounts);
  // A connection finished while the page was open opens its accounts.
  useEffect(() => {
    if (showAccounts) setAccountsOpen(true);
  }, [showAccounts]);
  const accountsButton = useRef<HTMLButtonElement>(null);
  function openAccounts() {
    setAccountsOpen(true);
    accountsButton.current?.focus();
  }
  // Touch-primary on phone: DESIGN.md asks for 40px targets there.
  const { isNarrowWidth } = useResponsive();
  const size = isNarrowWidth ? 'extra-large' : undefined;
  const { health, institution, history } = connection;
  const historyLine = history && historyStatus(t, history, i18n.language);
  // Loading needs the server's background jobs and a working sign-in.
  const canLoadHistory =
    (history?.state === 'incomplete' || history?.state === 'failed') &&
    connection.refreshEveryMs !== null &&
    !needsSignIn(health.action);
  const canAddInvestments =
    connection.investments === 'can_add' && !needsSignIn(health.action);
  const status = connectionStatus(t, health, now);
  const hint = connectionHint(t, health);
  const name = institution.name ?? t('Bank connection');
  // Refreshing cannot help while the bank needs the person to sign in.
  const canRefresh =
    connection.refreshEveryMs !== null &&
    !(health.state === 'action_needed' && needsSignIn(health.action));

  return (
    <View
      role="listitem"
      innerRef={rowRef}
      aria-current={isTarget || undefined}
      style={{
        // Marked with the signal color on its leading edge.
        boxShadow: isTarget ? `inset 3px 0 0 ${theme.brand}` : undefined,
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
          {hint ?? refreshSchedule(t, connection.refreshEveryMs)}
        </Text>
        {historyLine && (
          <Text
            aria-live="polite"
            style={{ fontSize: 12, color: theme.pageTextSubdued }}
          >
            {historyLine}
          </Text>
        )}
        {canAddInvestments && needsInvestmentsConsent && (
          <Text
            role="status"
            aria-live="polite"
            style={{ fontSize: 12, color: theme.warningText }}
          >
            <Trans>
              Plaid needs your permission to read investments for this
              connection.
            </Trans>
          </Text>
        )}
        {accountSummary && (
          <Button
            ref={accountsButton}
            variant="bare"
            size={size}
            aria-expanded={accountsOpen}
            onPress={() => setAccountsOpen(open => !open)}
            style={{
              alignSelf: 'flex-start',
              justifyContent: 'flex-start',
              marginLeft: -6,
              fontSize: 12,
              color:
                accountSummary.missing > 0
                  ? theme.warningText
                  : theme.pageTextSubdued,
            }}
          >
            {/* The arrow hangs, so a wrapped summary lines up under its text. */}
            <span style={{ display: 'flex', textAlign: 'left' }}>
              <span aria-hidden="true" style={{ whiteSpace: 'pre' }}>
                {accountsOpen ? '▾ ' : '▸ '}
              </span>
              <span>
                {accountSummary.missing > 0
                  ? t(
                      'Accounts · {{inBudget}} of {{total}} in this budget · {{missing}} not in the last refresh',
                      {
                        inBudget: accountSummary.inBudget,
                        total: accountSummary.total,
                        missing: accountSummary.missing,
                      },
                    )
                  : t('Accounts · {{inBudget}} of {{total}} in this budget', {
                      inBudget: accountSummary.inBudget,
                      total: accountSummary.total,
                    })}
              </span>
            </span>
          </Button>
        )}
      </View>

      <View
        style={{
          alignItems: isNarrowWidth ? 'flex-start' : 'flex-end',
          gap: 2,
        }}
      >
        <Text
          role="status"
          style={{ ...figure, color: toneColor[status.tone] }}
        >
          {status.label}
        </Text>
        {status.tone !== 'ok' && health.lastSuccessAt && (
          <Text style={{ ...figure, color: theme.pageTextSubdued }}>
            {lastSuccess(t, health.lastSuccessAt, now)}
          </Text>
        )}
      </View>

      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 6,
          alignItems: 'center',
        }}
      >
        {confirming ? (
          <>
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              <Trans>Disconnect and stop collecting?</Trans>
            </Text>
            <Button
              size={size}
              variant="bare"
              onPress={() => setConfirming(false)}
            >
              <Trans>Keep</Trans>
            </Button>
            <Button
              size={size}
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
            {needsSignIn(health.action) && (
              <Button
                size={size}
                variant="normal"
                isDisabled={isLinking}
                onPress={onReconnect}
              >
                <Trans>Reconnect</Trans>
              </Button>
            )}
            {canAddInvestments &&
              (needsInvestmentsConsent ? (
                <Button
                  size={size}
                  variant="normal"
                  isDisabled={isLinking}
                  aria-label={t('Allow investments for {{name}}', { name })}
                  onPress={onAllowInvestments}
                >
                  <Trans>Allow investments</Trans>
                </Button>
              ) : (
                <Button
                  size={size}
                  variant="bare"
                  aria-label={t('Add investments for {{name}}', { name })}
                  isDisabled={isAddingInvestments}
                  onPress={onAddInvestments}
                >
                  <Trans>Add investments</Trans>
                </Button>
              ))}
            {canLoadHistory && (
              <Button
                size={size}
                variant="bare"
                aria-label={t('Load history for {{name}}', { name })}
                onPress={onLoadHistory}
              >
                <Trans>Load history</Trans>
              </Button>
            )}
            {canRefresh && (
              <Button
                size={size}
                variant="bare"
                isDisabled={health.state === 'refreshing'}
                onPress={onRefresh}
              >
                <Trans>Refresh now</Trans>
              </Button>
            )}
            <Button
              size={size}
              variant="bare"
              onPress={() => setConfirming(true)}
            >
              <Trans>Disconnect</Trans>
            </Button>
          </>
        )}
      </View>
      {addToBudget?.(openAccounts)}
      {accountsOpen && accountsPanel}
    </View>
  );
}
