import { useLayoutEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type { CompositionMonth } from '@actual-app/core/shared/wealth/composition';
import type { WealthClass } from '@actual-app/core/shared/wealth/wealthModel';
import { css } from '@emotion/css';

import { Swatch } from '#components/charts/Swatch';
import { PortfolioLink } from '#components/portfolio/PortfolioLink';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { balanceColor } from '#util/moneyColor';

import { CLASS_COLORS } from './classColors';
import { classLabel, withMinus } from './wealthLabels';

const tableClass = css({
  width: '100%',
  borderCollapse: 'separate',
  borderSpacing: 0,
  fontSize: 13,
  '& th, & td': {
    borderTop: `1px solid ${theme.tableBorder}`,
    padding: '6px 0 6px 14px',
    textAlign: 'right',
    whiteSpace: 'nowrap',
    fontWeight: 400,
  },
  '& thead th, & thead td': { borderTop: 0, color: theme.pageTextSubdued },
  // The names stay in place while the months scroll.
  '& tr > :first-child': {
    position: 'sticky',
    left: 0,
    paddingLeft: 0,
    paddingRight: 8,
    textAlign: 'left',
    backgroundColor: theme.tableBackground,
  },
  '& tfoot th, & tfoot td': { fontWeight: 600 },
});

type CompositionTableProps = {
  months: Array<CompositionMonth & { tick: string; title: string }>;
  classes: readonly WealthClass[];
};

/** The chart's figures, and the key to its colors. */
export function CompositionTable({ months, classes }: CompositionTableProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const scroller = useRef<HTMLDivElement>(null);
  const first = months.at(0)?.month;

  // Long histories scroll sideways, starting at the latest month.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [first]);

  function figures(
    key: string,
    valueOf: (month: CompositionMonth) => number | null,
    isHeld: (month: CompositionMonth) => boolean,
  ) {
    return months.map(month => {
      const value = valueOf(month);
      return (
        <td
          key={`${key}-${month.month}`}
          style={{
            ...styles.tnum,
            color: value === null ? theme.pageTextSubdued : balanceColor(value),
          }}
        >
          {value === null ? (
            t('unknown')
          ) : (
            <PrivacyFilter>
              {withMinus(format(value, 'financial-no-decimals'))}
            </PrivacyFilter>
          )}
          {value !== null && isHeld(month) && (
            <>
              <span aria-hidden="true">*</span>
              <span style={styles.visuallyHidden}>
                <Trans>, not that month's balance</Trans>
              </span>
            </>
          )}
        </td>
      );
    });
  }

  return (
    <div
      role="group"
      aria-label={t('Balances by month')}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      ref={scroller}
      style={{ overflowX: 'auto' }}
    >
      <table className={tableClass} aria-label={t('Balances by month')}>
        <thead>
          <tr>
            <td />
            {months.map(month => (
              <th
                key={month.month}
                scope="col"
                aria-label={
                  month.isPartial
                    ? t('{{month}}, partial', { month: month.title })
                    : month.title
                }
              >
                {month.tick}
                {month.isPartial && (
                  <div style={{ fontSize: 11 }}>
                    <Trans>partial</Trans>
                  </div>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {classes.map(entry => (
            <tr key={entry}>
              <th scope="row">
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Swatch color={CLASS_COLORS[entry]} />
                  {entry === 'investment' ? (
                    // Its accounts and holdings are the Portfolio page's.
                    <PortfolioLink to="/portfolio">
                      {classLabel(t, entry)}
                    </PortfolioLink>
                  ) : (
                    classLabel(t, entry)
                  )}
                </span>
              </th>
              {figures(
                entry,
                month => month.values[entry],
                month => month.held.includes(entry),
              )}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              <Trans>Net worth</Trans>
            </th>
            {figures(
              'total',
              month => month.total,
              month => month.held.length > 0,
            )}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
