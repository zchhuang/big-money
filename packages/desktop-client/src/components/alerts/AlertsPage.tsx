import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { AlertEntity } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { describeError } from '#components/banksync/connectionStatus';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { Page } from '#components/Page';

import { AlertRow } from './AlertRow';
import { alertQueries, InboxError } from './queries';
import { useAlertAction } from './useAlerts';

function Panel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View
      role="list"
      aria-label={label}
      style={{
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      {children}
    </View>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <Text
      role="status"
      style={{
        padding: '12px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
        color: theme.pageTextSubdued,
      }}
    >
      {children}
    </Text>
  );
}

/**
 * The alerts inbox (W10): what the server raised for this person's
 * financial profile. Opening it marks the open alerts read.
 */
export function AlertsPage() {
  const { t } = useTranslation();
  const inbox = useQuery(alertQueries.inbox());
  const action = useAlertAction();
  const [showDismissed, setShowDismissed] = useState(false);
  // Alerts that were unread when this page showed them: still marked "new"
  // after the page marks them read, until the person leaves.
  const shownUnread = useRef(new Set<string>());
  const marked = useRef(new Set<string>());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const alerts: AlertEntity[] =
    inbox.data?.kind === 'ready' ? inbox.data.inbox.alerts : [];
  const unread = alerts.filter(
    alert => alert.state === 'open' && !alert.isRead && !alert.isDismissed,
  );
  for (const alert of unread) shownUnread.current.add(alert.id);
  const toMark = unread
    .map(alert => alert.id)
    .filter(id => !marked.current.has(id));
  const toMarkKey = toMark.join(',');
  const { mutate } = action;
  useEffect(() => {
    if (toMarkKey === '') return;
    const ids = toMarkKey.split(',');
    for (const id of ids) marked.current.add(id);
    mutate({ action: 'read', ids });
  }, [toMarkKey, mutate]);

  const open = alerts.filter(
    alert => alert.state === 'open' && !alert.isDismissed,
  );
  const dismissed = alerts.filter(
    alert => alert.state === 'open' && alert.isDismissed,
  );
  const resolved = alerts.filter(alert => alert.state === 'resolved');

  function rows(list: AlertEntity[]) {
    return list.map((alert, index) => (
      <AlertRow
        key={alert.id}
        alert={alert}
        isFirst={index === 0}
        isNew={shownUnread.current.has(alert.id)}
        now={now}
        isBusy={action.isPending}
        onDismiss={() => action.mutate({ action: 'dismiss', ids: [alert.id] })}
      />
    ));
  }

  let body: ReactNode;
  if (inbox.isPending) {
    body = (
      <View style={{ alignItems: 'center', padding: 30 }}>
        <AnimatedLoading
          aria-label={t('Loading alerts')}
          style={{
            width: 20,
            height: 20,
            color: theme.pageTextDark,
            ...styles.delayedFadeIn,
          }}
        />
      </View>
    );
  } else if (inbox.isError) {
    const reason =
      inbox.error instanceof InboxError ? inbox.error.reason : 'internal';
    body = (
      <View
        role="alert"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 10,
          padding: '12px 16px',
          border: `1px solid ${theme.tableBorder}`,
          borderRadius: 6,
          backgroundColor: theme.tableBackground,
        }}
      >
        <Text style={{ flex: '1 1 240px', color: theme.errorText }}>
          <Trans>Alerts could not be loaded.</Trans> {describeError(t, reason)}
        </Text>
        <Button variant="normal" onPress={() => void inbox.refetch()}>
          <Trans>Try again</Trans>
        </Button>
      </View>
    );
  } else if (inbox.data.kind === 'unavailable') {
    body = (
      <Note>
        <Trans>
          Alerts come from your server. They show here once you are signed in
          and this budget syncs with it.
        </Trans>
      </Note>
    );
  } else if (!inbox.data.inbox.enabled) {
    body = (
      <Note>
        <Trans>
          Your server has no bank connections set up, so there is nothing to
          alert you about yet.
        </Trans>
      </Note>
    );
  } else {
    body = (
      <>
        {open.length > 0 ? (
          <Panel label={t('Needs you')}>{rows(open)}</Panel>
        ) : (
          <Note>
            <Trans>Nothing needs you right now.</Trans>
          </Note>
        )}
        {action.data?.error && (
          <Text role="alert" style={{ color: theme.errorText }}>
            {describeError(t, action.data.error)}
          </Text>
        )}
        {dismissed.length > 0 && (
          <View style={{ gap: 8 }}>
            <Button
              variant="bare"
              aria-expanded={showDismissed}
              onPress={() => setShowDismissed(shown => !shown)}
              style={{
                alignSelf: 'flex-start',
                color: theme.pageTextSubdued,
              }}
            >
              {showDismissed
                ? t('Hide dismissed ({{count}})', { count: dismissed.length })
                : t('Show dismissed ({{count}})', { count: dismissed.length })}
            </Button>
            {showDismissed && (
              <Panel label={t('Dismissed')}>{rows(dismissed)}</Panel>
            )}
          </View>
        )}
        {resolved.length > 0 && (
          <View style={{ gap: 8 }}>
            <Text
              role="heading"
              aria-level={2}
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: theme.pageTextSubdued,
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              <Trans>Resolved in the last 30 days</Trans>
            </Text>
            <Panel label={t('Resolved')}>{rows(resolved)}</Panel>
          </View>
        )}
      </>
    );
  }

  return (
    <Page header={t('Alerts')}>
      <View
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 16,
          maxWidth: 800,
          paddingBottom: MOBILE_NAV_HEIGHT,
        }}
      >
        {body}
      </View>
    </Page>
  );
}
