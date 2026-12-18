import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import type { EquityCompany } from '@actual-app/core/types/models';

import { Amount } from '#components/portfolio/Amount';
import { Private } from '#components/portfolio/Private';
import { SummaryFigures } from '#components/portfolio/SummaryFigures';
import { usePortfolioMoney } from '#components/portfolio/usePortfolioMoney';
import { useLocale } from '#hooks/useLocale';

import { CompanyForm } from './CompanyForm';
import { formatPerShare, formatShares, priceBasisLabel } from './equityText';
import { GrantForm } from './GrantForm';
import { GrantsTable } from './GrantsTable';
import { NotInBudget } from './NotInBudget';
import { useEquityChange } from './useEquityChange';
import { VestingChart } from './VestingChart';

const USD = { code: 'USD', scale: 2 };

type CompanyViewProps = { company: EquityCompany; today: string };

/** One company: what has vested and is worth, how it vests, its grants. */
export function CompanyView({ company, today }: CompanyViewProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const money = usePortfolioMoney(USD, USD.code);
  const [editing, setEditing] = useState<'estimate' | 'grant' | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const change = useEquityChange();
  const date = (day: string) => monthUtils.format(day, 'MMM d, yyyy', locale);

  const shares = company.grants.reduce((sum, g) => sum + g.shares, 0);
  const vested = company.grants.reduce((sum, g) => sum + g.vested, 0);
  const lastVest = company.grants
    .map(g => g.fullyVestedOn)
    .filter((day): day is string => day !== null)
    .sort()
    .at(-1);
  const sumOf = (amount: EquityCompany['vestedValue']) => ({
    value: amount === null ? null : BigInt(amount.minor),
    missing: amount === null && company.grants.length > 0 ? 1 : 0,
  });

  return (
    <View style={{ gap: 24 }}>
      <View style={{ gap: 6 }}>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'baseline',
            gap: '4px 16px',
          }}
        >
          <span style={{ fontSize: 15, fontWeight: 600 }}>{company.name}</span>
          <span style={{ fontSize: 14, color: theme.pageTextSubdued }}>
            {company.price === null || company.priceAsOf === null ? (
              <Trans>No price per share yet, so its value is unknown.</Trans>
            ) : (
              t('{{price}} a share · {{basis}} as of {{date}}', {
                price: formatPerShare(company.price),
                basis: priceBasisLabel(t, company.priceBasis),
                date: date(company.priceAsOf),
              })
            )}
          </span>
          {editing !== 'estimate' && (
            <Button
              variant={company.price === null ? 'primary' : 'normal'}
              onPress={() => setEditing('estimate')}
            >
              {company.price === null ? (
                <Trans>Add a price per share</Trans>
              ) : (
                <Trans>Change estimate</Trans>
              )}
            </Button>
          )}
        </View>
        {editing === 'estimate' && (
          <View
            style={{
              padding: 16,
              marginTop: 8,
              backgroundColor: theme.tableBackground,
              border: `1px solid ${theme.tableBorder}`,
              borderRadius: 6,
            }}
          >
            <CompanyForm
              initial={company}
              today={today}
              isWorking={change.isWorking}
              error={change.error}
              onSave={async input => {
                const saved = await change.run(() =>
                  send('equity-company-save', {
                    id: company.id,
                    company: input,
                  }),
                );
                if (saved) setEditing(null);
              }}
              onCancel={() => {
                change.clearError();
                setEditing(null);
              }}
            />
          </View>
        )}
      </View>

      <NotInBudget accountId={company.accountId} name={company.name} />

      <SummaryFigures
        label={t('{{name}} in figures', { name: company.name })}
        valueLabel={t('Vested, in your net worth')}
        value={sumOf(company.vestedValue)}
        valueNote={
          company.vestedValue === null ? null : t('Options less their strike')
        }
        money={money}
        cells={[
          {
            key: 'unvested',
            label: t('Not vested yet'),
            figure: <Amount sum={sumOf(company.unvestedValue)} money={money} />,
            context: t('Not in your net worth'),
          },
          {
            key: 'shares',
            label: t('Shares vested'),
            figure: <Private>{formatShares(vested)}</Private>,
            context: t('of {{total}}', { total: formatShares(shares) }),
          },
          {
            key: 'last',
            label: t('Fully vested'),
            figure: lastVest ? date(lastVest) : '—',
            context:
              lastVest && lastVest > today
                ? t('{{count}} months from now', {
                    count: Math.max(
                      1,
                      Math.round(
                        monthUtils.differenceInCalendarDays(lastVest, today) /
                          30.44,
                      ),
                    ),
                  })
                : t('Nothing left to vest'),
          },
        ]}
      />

      <VestingChart timeline={company.timeline} today={today} money={money} />

      <View style={{ gap: 12 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
            <Trans>Grants</Trans>
          </h3>
          {editing !== 'grant' && (
            <Button
              variant={company.grants.length === 0 ? 'primary' : 'normal'}
              onPress={() => setEditing('grant')}
            >
              <Trans>Add grant</Trans>
            </Button>
          )}
        </View>
        {editing === 'grant' && (
          <View
            style={{
              padding: 16,
              backgroundColor: theme.tableBackground,
              border: `1px solid ${theme.tableBorder}`,
              borderRadius: 6,
            }}
          >
            <GrantForm
              initial={null}
              today={today}
              isWorking={change.isWorking}
              error={change.error}
              onSave={async grant => {
                const saved = await change.run(() =>
                  send('equity-grant-save', { companyId: company.id, grant }),
                );
                if (saved) setEditing(null);
              }}
              onCancel={() => {
                change.clearError();
                setEditing(null);
              }}
            />
          </View>
        )}
        {company.grants.length === 0 && editing !== 'grant' ? (
          <p style={{ margin: 0, color: theme.pageTextSubdued }}>
            <Trans>
              Add each grant as your grant notice states it: options, RSUs or
              shares you own.
            </Trans>
          </p>
        ) : (
          company.grants.length > 0 && (
            <GrantsTable
              companyId={company.id}
              grants={company.grants}
              today={today}
              money={money}
            />
          )
        )}
        <p style={{ margin: 0, fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>
            Only vested shares count toward net worth, at your price per share;
            options count less their strike, and never below zero. The value is
            yours to estimate: the app does not value the company.
          </Trans>
        </p>
      </View>

      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          paddingTop: 16,
          borderTop: `1px solid ${theme.tableBorder}`,
        }}
      >
        {isRemoving ? (
          <>
            <span>
              <Trans>
                Remove {{ name: company.name }} with its grants and documents?
                Its account stays in your budget, worth nothing.
              </Trans>
            </span>
            <Button
              isDisabled={change.isWorking}
              onPress={() =>
                void change.run(() =>
                  send('equity-company-remove', { id: company.id }),
                )
              }
              style={{ color: theme.errorText }}
            >
              <Trans>Remove</Trans>
            </Button>
            <Button variant="bare" onPress={() => setIsRemoving(false)}>
              <Trans>Keep it</Trans>
            </Button>
          </>
        ) : (
          <Button variant="bare" onPress={() => setIsRemoving(true)}>
            <Trans>Remove {{ name: company.name }}…</Trans>
          </Button>
        )}
      </View>
    </View>
  );
}
