import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { css } from '@emotion/css';

import { Link } from '#components/common/Link';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';

import { ChangeFigure } from './ChangeFigure';
import { ClassPicker } from './ClassPicker';
import { UnknownCount } from './UnknownCount';
import { accountFreshness, classLabel, withMinus } from './wealthLabels';
import { addUp } from './wealthModel';
import type { ClassSummary, Total, WealthClass } from './wealthModel';
import type { WealthSources } from './wealthSources';

const tableClass = css({
  width: '100%',
  borderCollapse: 'separate',
  borderSpacing: 0,
  '& th, & td': {
    borderBottom: `1px solid ${theme.tableBorder}`,
    padding: '6px 0',
    textAlign: 'left',
    fontWeight: 400,
    verticalAlign: 'middle',
  },
  '& tbody:last-child tr:last-child th, & tbody:last-child tr:last-child td': {
    borderBottom: 0,
  },
  '& td': { whiteSpace: 'nowrap', paddingLeft: 10 },
  '& thead td, & tbody td': { textAlign: 'right' },
});

const figureStyle = {
  ...styles.tnum,
  fontFamily: 'var(--font-family-figure)',
} as const;

type BalanceSheetProps = {
  title: string;
  classes: ClassSummary[];
  sources: WealthSources;
  now: number;
};

/** One side of the balance sheet: each class, then its accounts. */
export function BalanceSheet({
  title,
  classes,
  sources,
  now,
}: BalanceSheetProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const [open, setOpen] = useState<WealthClass[]>([]);
  const balances = classes.map(entry => entry.balance);
  const total: Total = {
    value: addUp(balances.map(entry => entry.value)).value,
    unknown: balances.reduce((count, entry) => count + entry.unknown, 0),
  };

  // Something left out always shows beside the figure it is missing from.
  function figure({ value, unknown }: Total) {
    return (
      <>
        {value === null ? (
          t('unknown')
        ) : (
          <PrivacyFilter>{withMinus(format(value, 'financial'))}</PrivacyFilter>
        )}
        <UnknownCount total={{ value, unknown }} />
      </>
    );
  }

  return (
    <table className={tableClass} aria-label={title}>
      <thead>
        <tr>
          <th scope="col" style={{ fontSize: 15, fontWeight: 600 }}>
            {title}
          </th>
          <td style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {t('this month')}
          </td>
          <td style={{ ...figureStyle, fontWeight: 600 }}>{figure(total)}</td>
        </tr>
      </thead>
      {classes.map(entry => {
        const label = classLabel(t, entry.class);
        // A phone shows the classes; each opens to its accounts.
        const isOpen = !isNarrowWidth || open.includes(entry.class);
        return (
          <tbody key={entry.class}>
            <tr>
              <th scope="row" style={{ fontWeight: 600 }}>
                {isNarrowWidth ? (
                  <Button
                    variant="bare"
                    aria-expanded={isOpen}
                    onPress={() =>
                      setOpen(
                        isOpen
                          ? open.filter(value => value !== entry.class)
                          : [...open, entry.class],
                      )
                    }
                    style={{
                      minHeight: 40,
                      padding: '0 8px 0 0',
                      fontWeight: 600,
                      fontSize: 15,
                    }}
                  >
                    <span aria-hidden style={{ width: 16 }}>
                      {isOpen ? '▾' : '▸'}
                    </span>
                    {label}
                  </Button>
                ) : (
                  label
                )}
              </th>
              <td style={{ fontSize: 12 }}>
                {entry.change.value === null ? (
                  <span style={{ color: theme.pageTextSubdued }}>
                    {t('unknown')}
                  </span>
                ) : (
                  <ChangeFigure amount={entry.change.value} />
                )}
                {/* The balance beside it already counts an unknown balance. */}
                {entry.change.unknown > entry.balance.unknown && (
                  <UnknownCount total={entry.change} />
                )}
              </td>
              <td style={{ ...figureStyle, fontWeight: 500 }}>
                {figure(entry.balance)}
              </td>
            </tr>
            {isOpen &&
              entry.accounts.map(account => {
                const freshness = account.isLinked
                  ? accountFreshness(t, account.id, sources, now)
                  : null;
                return (
                  <tr key={account.id} style={{ color: theme.pageTextSubdued }}>
                    <th
                      scope="row"
                      colSpan={2}
                      style={{ paddingLeft: isNarrowWidth ? 16 : 14 }}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          flexWrap: 'wrap',
                          alignItems: 'center',
                          columnGap: 4,
                        }}
                      >
                        <Link
                          variant="internal"
                          to={`/accounts/${account.id}`}
                          style={{
                            color: 'inherit',
                            textDecoration: 'none',
                            ...(isNarrowWidth && {
                              display: 'flex',
                              alignItems: 'center',
                              minHeight: 40,
                            }),
                          }}
                        >
                          {account.name}
                        </Link>
                        {account.isLinked === false && (
                          <ClassPicker account={account} />
                        )}
                        {freshness && (
                          <span
                            style={{
                              ...figureStyle,
                              fontSize: 12,
                              color: freshness.isProblem
                                ? theme.errorText
                                : undefined,
                            }}
                          >
                            {freshness.isProblem
                              ? freshness.label
                              : `· ${freshness.label}`}
                          </span>
                        )}
                      </View>
                    </th>
                    <td style={figureStyle}>
                      {figure({ value: account.balance, unknown: 0 })}
                      {account.isPartial && (
                        <div style={{ fontSize: 11 }}>{t('partial')}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        );
      })}
    </table>
  );
}
