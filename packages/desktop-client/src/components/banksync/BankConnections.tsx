import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { collectionThrough } from '@actual-app/core/shared/account-collections';
import type { BankConnectionEntity } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { accountQueries } from '#accounts';

import { BankAccountMappings } from './BankAccountMappings';
import { BankConnectionRow } from './BankConnectionRow';
import { describeError } from './connectionStatus';
import { ConnectionsUnavailable } from './ConnectionsUnavailable';
import { reopenSignIn, useBankConnections } from './useBankConnections';
import { useFinancialAccounts } from './useFinancialAccounts';

/**
 * Source health for bank connections (DESIGN.md section 5): each connection
 * with its freshness and, when it stops collecting, the fix on its own row.
 * Plaid is the only way to connect an account; when the server cannot
 * connect any, the section says why instead.
 */
type BankConnectionsProps = {
  /** Placement, such as padding: applied only when the section shows. */
  style?: CSSProperties;
  /** The connection to bring into view, as when an alert opens Connections. */
  focusConnection?: string | null;
};

export function BankConnections({
  style,
  focusConnection = null,
}: BankConnectionsProps = {}) {
  const { t } = useTranslation();
  const {
    connections,
    available,
    unavailableReason,
    loading,
    loaded,
    listError,
    actionError,
    link,
    justConnected,
    connect,
    cancelLink,
    refresh,
    loadHistory,
    addInvestments,
    allowInvestments,
    consentFor,
    adding,
    remove,
  } = useBankConnections();
  // Reloaded when a connection completes or refreshes: accounts arrive
  // with its first refresh, and a bank may add more later. Adding
  // investments brings holdings, so that reloads them too.
  const financial = useFinancialAccounts(
    [
      justConnected,
      ...connections.map(
        connection =>
          `${connection.connectionId}:${connection.health.lastSuccessAt}:${connection.investments}`,
      ),
    ].join('|'),
  );
  const { data: budgetAccounts = [] } = useQuery(accountQueries.listActive());
  const { isNarrowWidth } = useResponsive();
  const size = isNarrowWidth ? 'extra-large' : undefined;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (loading) return null;

  // Where its bank accounts go, when the budget can map them at all.
  function accountsOf(connection: BankConnectionEntity) {
    if (!financial.available) return {};
    const accounts = financial.forConnection(
      connection.provider,
      connection.connectionId,
    );
    const name = connection.institution.name ?? t('this bank');
    return {
      accountSummary: {
        total: accounts.length,
        // Only open budget accounts count: one mapped to an account closed
        // or deleted since imports nothing.
        inBudget: accounts.filter(account =>
          budgetAccounts.some(
            budgetAccount => budgetAccount.id === account.actualAccountId,
          ),
        ).length,
        missing: accounts.filter(
          account =>
            collectionThrough(
              account,
              connection.provider,
              connection.connectionId,
            )?.missing === true,
        ).length,
      },
      accountsPanel: (
        <BankAccountMappings
          connectionName={name}
          investments={connection.investments}
          accounts={accounts}
          allAccounts={financial.accounts}
          institutions={Object.fromEntries(
            connections.map(c => [c.connectionId, c.institution.name]),
          )}
          budgetAccounts={budgetAccounts}
          saving={financial.saving}
          errors={financial.errors}
          provider={connection.provider}
          connectionId={connection.connectionId}
          now={now}
          distinct={financial.distinct}
          onMarkDistinct={financial.markDistinct}
          onPreview={financial.preview}
          onChoose={financial.choose}
        />
      ),
    };
  }
  const isLinking = link.status === 'waiting' || link.status === 'starting';
  const errors = [
    { source: 'link', reason: link.status === 'error' ? link.error : null },
    { source: 'action', reason: actionError },
    { source: 'list', reason: listError },
  ].filter(error => error.reason !== null);

  return (
    <View style={{ gap: 12, ...style }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <View style={{ gap: 4 }}>
          {/* On a phone the page header already says Connections. */}
          {!isNarrowWidth && (
            <Text style={{ fontSize: 20, fontWeight: 600 }}>
              <Trans>Connections</Trans>
            </Text>
          )}
          <Text style={{ color: theme.pageTextSubdued }}>
            <Trans>
              Banks, cards, investments and loans, connected through Plaid. Each
              one refreshes on its own and tells you here when it needs you.
            </Trans>
          </Text>
        </View>
        {available && (
          <Button
            size={size}
            variant="primary"
            isDisabled={isLinking}
            onPress={() => connect()}
          >
            <Trans>Connect an account</Trans>
          </Button>
        )}
      </View>

      {!available && <ConnectionsUnavailable reason={unavailableReason} />}

      {link.status === 'waiting' && (
        <View
          role="status"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            padding: '10px 16px',
            border: `1px solid ${theme.tableBorder}`,
            borderRadius: 6,
            backgroundColor: theme.tableBackground,
          }}
        >
          <Text style={{ flex: '1 1 240px' }}>
            {link.opened ? (
              <Trans>
                Finish signing in with your bank in the new tab. This updates
                when you are done.
              </Trans>
            ) : (
              <Trans>
                Open the bank sign-in to finish connecting. This updates when
                you are done.
              </Trans>
            )}
          </Text>
          {/* Opens the sign-in again if the tab was blocked or closed. */}
          <Button
            size={size}
            variant={link.opened ? 'normal' : 'primary'}
            onPress={() => reopenSignIn(link.url)}
          >
            <Trans>Open bank sign-in</Trans>
          </Button>
          <Button size={size} variant="bare" onPress={cancelLink}>
            <Trans>Stop waiting</Trans>
          </Button>
        </View>
      )}

      {errors.map(({ source, reason }) => (
        <Text key={source} role="alert" style={{ color: theme.errorText }}>
          {reason && describeError(t, reason)}
        </Text>
      ))}

      {available && (
        <View
          role="list"
          aria-label={t('Bank connections')}
          style={{
            border: `1px solid ${theme.tableBorder}`,
            borderRadius: 6,
            backgroundColor: theme.tableBackground,
            overflow: 'hidden',
          }}
        >
          {!loaded ? (
            <Text
              style={{ padding: '14px 16px', color: theme.pageTextSubdued }}
            >
              <Trans>Your connections could not be loaded.</Trans>
            </Text>
          ) : connections.length === 0 ? (
            <Text
              style={{ padding: '14px 16px', color: theme.pageTextSubdued }}
            >
              <Trans>
                Nothing connected yet. Connect an account to start collecting
                its balances and transactions.
              </Trans>
            </Text>
          ) : (
            connections.map((connection, index) => (
              <BankConnectionRow
                key={connection.connectionId}
                connection={connection}
                isFirst={index === 0}
                now={now}
                isLinking={isLinking}
                onReconnect={() =>
                  connect(
                    connection.health.action === 'reconnect'
                      ? { replaces: connection.connectionId }
                      : { connectionId: connection.connectionId },
                  )
                }
                onRefresh={() => void refresh(connection.connectionId)}
                onLoadHistory={() => void loadHistory(connection.connectionId)}
                onAddInvestments={() =>
                  void addInvestments(connection.connectionId)
                }
                onAllowInvestments={() =>
                  allowInvestments(connection.connectionId)
                }
                needsInvestmentsConsent={consentFor === connection.connectionId}
                isAddingInvestments={adding.includes(connection.connectionId)}
                onDisconnect={() => void remove(connection.connectionId)}
                showAccounts={connection.connectionId === justConnected}
                isTarget={connection.connectionId === focusConnection}
                {...accountsOf(connection)}
              />
            ))
          )}
        </View>
      )}
    </View>
  );
}
