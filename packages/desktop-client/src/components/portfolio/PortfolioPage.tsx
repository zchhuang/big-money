import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { describeError } from '#components/banksync/connectionStatus';
import { Link } from '#components/common/Link';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { useFormat } from '#hooks/useFormat';

import { PortfolioAccountsTable } from './PortfolioAccountsTable';
import {
  attentionLine,
  bareCurrency,
  formatMoney,
  gainContext,
  valueContext,
} from './portfolioFigures';
import { PortfolioError, portfolioQueries } from './queries';
import { StatStrip } from './StatStrip';

function Note({ children }: { children: ReactNode }) {
  return (
    <View
      role="status"
      style={{
        gap: 12,
        padding: '12px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
        color: theme.pageTextSubdued,
      }}
    >
      {children}
    </View>
  );
}

/**
 * The portfolio overview (W5.1): every investment account's value, gain and
 * cash, in one Stat Strip per currency, then each account with when it was
 * read and whether it matches the broker. A figure the server does not know
 * reads "unknown", never zero.
 */
export function PortfolioPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const portfolio = useQuery(portfolioQueries.overview());

  let body: ReactNode;
  if (portfolio.isPending) {
    body = (
      <View style={{ alignItems: 'center', padding: 30 }}>
        <AnimatedLoading
          aria-label={t('Loading portfolio')}
          style={{
            width: 20,
            height: 20,
            color: theme.pageTextDark,
            ...styles.delayedFadeIn,
          }}
        />
      </View>
    );
  } else if (portfolio.data === undefined) {
    // A failed refresh keeps the last figures; this is a first load that
    // failed.
    const reason =
      portfolio.error instanceof PortfolioError
        ? portfolio.error.reason
        : 'internal';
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
          <Trans>The portfolio could not be loaded.</Trans>{' '}
          {describeError(t, reason)}
        </Text>
        <Button variant="normal" onPress={() => void portfolio.refetch()}>
          <Trans>Try again</Trans>
        </Button>
      </View>
    );
  } else if (portfolio.data.kind === 'unavailable') {
    body = (
      <Note>
        <Text>
          <Trans>
            Investments come from your server. They show here once you are
            signed in, this budget syncs with it, and the server has bank
            connections set up.
          </Trans>
        </Text>
      </Note>
    );
  } else if (portfolio.data.overview.accounts.length === 0) {
    body = (
      <Note>
        <Text>
          <Trans>
            No investment accounts yet. Connect a brokerage in Connections and
            its holdings show here.
          </Trans>
        </Text>
        <Link
          variant="button"
          buttonVariant="primary"
          to="/connections"
          style={{ alignSelf: 'flex-start' }}
        >
          <Trans>Open Connections</Trans>
        </Link>
      </Note>
    );
  } else {
    const { overview } = portfolio.data;
    const unknown = t('unknown');
    const bareCode = bareCurrency(overview.totals);
    body = (
      <>
        {/* A previous read's figures stay; the failure shows above them. */}
        {portfolio.isRefetchError && (
          <View
            role="alert"
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Text style={{ flex: '1 1 240px', color: theme.errorText }}>
              <Trans>Could not refresh. These are the last figures read.</Trans>
            </Text>
            <Button variant="normal" onPress={() => void portfolio.refetch()}>
              <Trans>Retry</Trans>
            </Button>
          </View>
        )}
        {overview.totals.map(totals => {
          const attention = attentionLine(t, totals);
          const several = overview.totals.length > 1;
          return (
            <View key={totals.currency.code} style={{ gap: 8 }}>
              <StatStrip
                label={
                  several
                    ? t('Portfolio in {{code}}', { code: totals.currency.code })
                    : t('Portfolio')
                }
                cells={[
                  {
                    label: several
                      ? t('Value ({{code}})', { code: totals.currency.code })
                      : t('Value'),
                    value: totals.total
                      ? formatMoney(totals.total, format, { bareCode })
                      : unknown,
                    context: valueContext(t, totals),
                  },
                  {
                    label: t('Unrealized gain'),
                    value: totals.unrealizedGain
                      ? formatMoney(totals.unrealizedGain, format, {
                          signed: true,
                          bareCode,
                        })
                      : unknown,
                    context: gainContext(t, totals),
                  },
                  {
                    label: t('Cash'),
                    value: totals.cash
                      ? formatMoney(totals.cash, format, { bareCode })
                      : unknown,
                    context: t('cash and sweep'),
                  },
                ]}
              />
              {attention && (
                <Text
                  role="status"
                  style={{
                    ...styles.tnum,
                    fontFamily: 'var(--font-family-figure)',
                    fontSize: 12,
                    color: theme.warningText,
                  }}
                >
                  {attention}
                </Text>
              )}
            </View>
          );
        })}
        <PortfolioAccountsTable
          accounts={overview.accounts}
          bareCode={bareCode}
        />
      </>
    );
  }

  return (
    <Page
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('Portfolio')} />
        ) : (
          t('Portfolio')
        )
      }
    >
      <View
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 16,
          maxWidth: 1000,
          paddingBottom: MOBILE_NAV_HEIGHT,
        }}
      >
        {body}
      </View>
    </Page>
  );
}
