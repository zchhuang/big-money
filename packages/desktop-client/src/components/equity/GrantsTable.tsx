import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { EquityGrant } from '@actual-app/core/types/models';

import type { MoneyFormat } from '#components/portfolio/usePortfolioMoney';

import { GrantRow } from './GrantRow';

type GrantsTableProps = {
  companyId: string;
  grants: readonly EquityGrant[];
  today: string;
  money: MoneyFormat;
};

/** Every grant of a company, oldest first; a name opens it to edit. */
export function GrantsTable({
  companyId,
  grants,
  today,
  money,
}: GrantsTableProps) {
  const { t } = useTranslation();
  const headings = [
    { label: t('Grant'), isFigure: false },
    { label: t('Granted'), isFigure: false },
    { label: t('Shares'), isFigure: true },
    { label: t('Strike'), isFigure: true },
    { label: t('Vested'), isFigure: true },
    { label: t('Unvested'), isFigure: true },
    { label: t('Vested value'), isFigure: true },
    { label: t('Fully vested'), isFigure: false },
  ];
  return (
    <View style={{ overflowX: 'auto' }}>
      <table
        aria-label={t('Grants')}
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: 14,
          backgroundColor: theme.tableBackground,
          border: `1px solid ${theme.tableBorder}`,
          borderRadius: 6,
        }}
      >
        <thead>
          <tr>
            {headings.map(({ label, isFigure }) => (
              <th
                key={label}
                scope="col"
                style={{
                  padding: '8px 12px',
                  fontSize: 12,
                  fontWeight: 400,
                  color: theme.pageTextSubdued,
                  textAlign: isFigure ? 'right' : 'left',
                  whiteSpace: 'nowrap',
                }}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grants.map(grant => (
            <GrantRow
              key={grant.id}
              companyId={companyId}
              grant={grant}
              today={today}
              money={money}
            />
          ))}
        </tbody>
      </table>
    </View>
  );
}
