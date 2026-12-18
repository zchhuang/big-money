import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import type { EquityGrant } from '@actual-app/core/types/models';

import { FinancialText } from '#components/FinancialText';
import { Private } from '#components/portfolio/Private';
import type { MoneyFormat } from '#components/portfolio/usePortfolioMoney';
import { useLocale } from '#hooks/useLocale';

import { formatPerShare, formatShares, grantKindLabel } from './equityText';
import { GrantDocuments } from './GrantDocuments';
import { GrantForm } from './GrantForm';
import { useEquityChange } from './useEquityChange';

type GrantRowProps = {
  companyId: string;
  grant: EquityGrant;
  today: string;
  money: MoneyFormat;
};

const cell = { padding: '10px 12px', whiteSpace: 'nowrap' } as const;
const figure = { ...cell, ...styles.tnum, textAlign: 'right' } as const;

/** One grant, with its edit form and documents opened under it. */
export function GrantRow({ companyId, grant, today, money }: GrantRowProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const [isOpen, setIsOpen] = useState(false);
  const { run, isWorking, error } = useEquityChange();
  const date = (day: string) => monthUtils.format(day, 'MMM d, yyyy', locale);
  const name = grant.label || grantKindLabel(t, grant.kind);

  return (
    <>
      <tr style={{ borderTop: `1px solid ${theme.tableBorder}` }}>
        <th scope="row" style={{ ...cell, textAlign: 'left', fontWeight: 500 }}>
          <Button
            variant="bare"
            aria-expanded={isOpen}
            onPress={() => setIsOpen(!isOpen)}
            style={{ padding: 0, fontWeight: 500, color: theme.pageText }}
          >
            <span
              style={{
                textDecoration: 'underline',
                textUnderlineOffset: 3,
              }}
            >
              {name}
            </span>
          </Button>
          <div
            style={{
              fontSize: 12,
              fontWeight: 400,
              color: theme.pageTextSubdued,
            }}
          >
            {grantKindLabel(t, grant.kind)}
            {grant.documents.length > 0 &&
              ` · ${t('{{count}} documents', { count: grant.documents.length })}`}
          </div>
        </th>
        <td style={{ ...cell, color: theme.pageTextSubdued }}>
          {date(grant.grantedOn)}
        </td>
        <td style={figure}>
          <Private>{formatShares(grant.shares)}</Private>
        </td>
        <td style={figure}>
          {grant.strike === null ? (
            <span style={{ color: theme.pageTextSubdued }}>—</span>
          ) : (
            <Private>{formatPerShare(grant.strike)}</Private>
          )}
        </td>
        <td style={figure}>
          <Private>{formatShares(grant.vested)}</Private>
        </td>
        <td style={{ ...figure, color: theme.pageTextSubdued }}>
          <Private>{formatShares(grant.unvested)}</Private>
        </td>
        <td style={figure}>
          {grant.vestedValue === null ? (
            <span style={{ color: theme.pageTextSubdued }}>
              <Trans>unknown</Trans>
            </span>
          ) : (
            <Private>
              <FinancialText>{money(grant.vestedValue)}</FinancialText>
            </Private>
          )}
        </td>
        <td style={{ ...cell, color: theme.pageTextSubdued }}>
          {grant.fullyVestedOn === null
            ? t('Owned')
            : grant.fullyVestedOn <= today
              ? t('Done {{date}}', { date: date(grant.fullyVestedOn) })
              : date(grant.fullyVestedOn)}
        </td>
      </tr>
      {isOpen && (
        <tr>
          <td
            colSpan={8}
            style={{
              padding: '16px 12px 20px',
              backgroundColor: theme.tableBackground,
              borderTop: `1px solid ${theme.tableBorder}`,
            }}
          >
            <View style={{ gap: 24 }}>
              <GrantForm
                initial={grant}
                today={today}
                isWorking={isWorking}
                error={error}
                onSave={async input => {
                  const saved = await run(() =>
                    send('equity-grant-save', {
                      companyId,
                      id: grant.id,
                      grant: input,
                    }),
                  );
                  if (saved) setIsOpen(false);
                }}
                onCancel={() => setIsOpen(false)}
              />
              <GrantDocuments grantId={grant.id} documents={grant.documents} />
              <View style={{ flexDirection: 'row' }}>
                <Button
                  variant="bare"
                  isDisabled={isWorking}
                  onPress={() =>
                    void run(() =>
                      send('equity-grant-remove', { id: grant.id }),
                    )
                  }
                  style={{ color: theme.errorText }}
                >
                  <Trans>Remove this grant</Trans>
                </Button>
              </View>
            </View>
          </td>
        </tr>
      )}
    </>
  );
}
