import { useState } from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import type { EquityCompanyInput } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { OptionTabs } from '#components/portfolio/OptionTabs';
import { PortfolioLoading } from '#components/portfolio/PortfolioLoading';
import { PortfolioNote } from '#components/portfolio/PortfolioNote';
import { WealthAlert } from '#components/wealth/WealthAlert';

import { CompanyForm } from './CompanyForm';
import { CompanyView } from './CompanyView';
import { describeEquityError } from './equityText';
import { EquityError, equityQueries } from './queries';
import { useEquityChange } from './useEquityChange';

/** Today as the server counts vesting: a UTC day. */
function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Puts a new company's investment account in the open budget, off budget:
 * the person made it here, so nobody is asked (L055). Refused on the server
 * if someone already decided about it. The company is saved either way, and
 * its view offers to add the account when it is not in this budget.
 */
async function addToThisBudget(companyId: string, name: string) {
  try {
    const overview = await send('equity-overview-get');
    if ('error' in overview) return;
    const company = overview.data.companies.find(c => c.id === companyId);
    if (!company?.accountId) return;
    await send('financial-account-map-new', {
      id: company.accountId,
      name,
      // The budget's day, not the server's: a row dated tomorrow would not
      // count in today's balance.
      importStartDate: monthUtils.currentDay(),
      onlyUndecided: true,
    });
  } catch {
    // Not added: the company's view says so, with a button to add it.
  }
}

/**
 * Equity in a private company, entered by hand (a stock plan at Carta): the
 * grants, how they vest, and what the vested part is worth at the owner's
 * estimate. Under Accounts, beside the account list.
 */
export function EquityPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const equity = useQuery(equityQueries.overview());
  const [selected, setSelected] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const change = useEquityChange();
  const today = utcToday();

  async function addCompany(input: EquityCompanyInput) {
    const saved = await change.run(async () => {
      const result = await send('equity-company-save', { company: input });
      if ('error' in result) return result;
      await addToThisBudget(result.data.id, input.name);
      return result;
    });
    if (saved) {
      setSelected(saved.id);
      setIsAdding(false);
    }
  }

  let body: ReactNode;
  if (equity.isPending) {
    body = <PortfolioLoading />;
  } else if (equity.data === undefined) {
    const reason =
      equity.error instanceof EquityError ? equity.error.reason : 'internal';
    body = (
      <WealthAlert onRetry={() => void equity.refetch()}>
        <Trans>Your equity could not be loaded.</Trans>{' '}
        {describeEquityError(t, reason)}
      </WealthAlert>
    );
  } else if (equity.data.kind === 'unavailable') {
    body = (
      <PortfolioNote>
        <Text>
          <Trans>
            Equity is kept on your server, encrypted with its bank key. It shows
            here once you are signed in, this budget syncs with it, and the
            server has bank connections set up.
          </Trans>
        </Text>
      </PortfolioNote>
    );
  } else {
    const { companies } = equity.data.overview;
    const current =
      companies.find(company => company.id === selected) ?? companies[0];
    const form = (
      <View
        style={{
          padding: 16,
          backgroundColor: theme.tableBackground,
          border: `1px solid ${theme.tableBorder}`,
          borderRadius: 6,
        }}
      >
        <CompanyForm
          initial={null}
          today={today}
          isWorking={change.isWorking}
          error={change.error}
          onSave={input => void addCompany(input)}
          onCancel={
            companies.length > 0
              ? () => {
                  change.clearError();
                  setIsAdding(false);
                }
              : undefined
          }
        />
      </View>
    );
    body =
      companies.length === 0 ? (
        <View style={{ gap: 16, maxWidth: 760 }}>
          <Text style={{ color: theme.pageTextSubdued }}>
            <Trans>
              Stock in a private company, such as a plan held at Carta, has no
              bank connection. Enter the company and your estimate of a share,
              then each grant: what has vested counts toward your net worth, as
              an investment account of its own.
            </Trans>
          </Text>
          {form}
        </View>
      ) : (
        <>
          {equity.isRefetchError && (
            <WealthAlert onRetry={() => void equity.refetch()}>
              <Trans>Could not refresh. These are the last figures read.</Trans>
            </WealthAlert>
          )}
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              borderBottom: `1px solid ${theme.tableBorder}`,
            }}
          >
            <OptionTabs
              label={t('Companies')}
              options={companies.map(company => ({
                value: company.id,
                label: company.name,
              }))}
              value={current.id}
              onChange={setSelected}
            />
            {!isAdding && (
              <Button variant="bare" onPress={() => setIsAdding(true)}>
                <Trans>Add company</Trans>
              </Button>
            )}
          </View>
          {isAdding && form}
          <CompanyView key={current.id} company={current} today={today} />
        </>
      );
  }

  return (
    <Page
      header={
        isNarrowWidth ? (
          <MobilePageHeader
            title={t('Equity')}
            leftContent={<MobileBackButton />}
            privacyToggle
          />
        ) : (
          t('Equity')
        )
      }
    >
      <View
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 16,
          paddingBottom: MOBILE_NAV_HEIGHT,
        }}
      >
        {body}
      </View>
    </Page>
  );
}
