import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';
import type { OneOffsTally } from '@actual-app/core/shared/one-offs';

import { Amount } from '#components/budget/overTime/Amount';
import { useLocale } from '#hooks/useLocale';

/** Each category by month, with the year's total last. */
export function OneOffsTable({ tally }: { tally: OneOffsTally }) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const { year, categories } = tally;
  const months = Array.from({ length: 12 }, (_, index) =>
    monthUtils.format(
      `${year}-${String(index + 1).padStart(2, '0')}`,
      'MMM',
      locale,
    ),
  );
  const totals = months.map((_, index) =>
    categories.reduce((sum, { months: own }) => sum + own[index], 0),
  );
  const cell = {
    padding: isNarrowWidth ? '8px 8px' : '7px 10px',
    textAlign: 'right',
    whiteSpace: 'nowrap',
    borderTop: `1px solid ${theme.tableBorder}`,
  } as const;
  // The category stays in view while the months scroll on a phone.
  const name = {
    ...cell,
    textAlign: 'left',
    position: 'sticky',
    left: 0,
    backgroundColor: theme.tableBackground,
    whiteSpace: 'normal',
    minWidth: isNarrowWidth ? 120 : 180,
  } as const;
  const figure = (value: number) =>
    value === 0 ? (
      <span aria-label={t('Nothing')} style={{ color: theme.pageTextSubdued }}>
        ·
      </span>
    ) : (
      <Amount value={value} />
    );

  return (
    <div
      role="region"
      aria-label={t('By category and month')}
      tabIndex={0}
      style={{
        overflowX: 'auto',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          fontSize: isNarrowWidth ? 13 : 14,
        }}
      >
        <thead>
          <tr style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            <th style={{ ...name, borderTop: 0, fontWeight: 400 }}>
              <Trans>Category</Trans>
            </th>
            {months.map(month => (
              <th
                key={month}
                scope="col"
                style={{ ...cell, borderTop: 0, fontWeight: 400 }}
              >
                {month}
              </th>
            ))}
            <th scope="col" style={{ ...cell, borderTop: 0, fontWeight: 600 }}>
              {year}
            </th>
          </tr>
        </thead>
        <tbody>
          {categories.map(category => (
            <tr key={category.id}>
              <th scope="row" style={{ ...name, fontWeight: 500 }}>
                {category.name}
                <span
                  style={{
                    display: 'block',
                    fontSize: 12,
                    fontWeight: 400,
                    color: theme.pageTextSubdued,
                  }}
                >
                  {category.groupName}
                </span>
              </th>
              {category.months.map((value, index) => (
                <td key={index} style={cell}>
                  {figure(value)}
                </td>
              ))}
              <td style={{ ...cell, fontWeight: 600 }}>
                {figure(category.total)}
              </td>
            </tr>
          ))}
          <tr style={{ fontWeight: 600 }}>
            <th scope="row" style={{ ...name, fontWeight: 600 }}>
              <Trans>Total</Trans>
            </th>
            {totals.map((value, index) => (
              <td key={index} style={cell}>
                {figure(value)}
              </td>
            ))}
            <td style={cell}>{figure(tally.total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
