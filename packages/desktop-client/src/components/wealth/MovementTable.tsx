import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import * as monthUtils from '@actual-app/core/shared/months';
import { hasUnknownStart } from '@actual-app/core/shared/wealth/movement';
import type { Movement } from '@actual-app/core/shared/wealth/movement';
import type { Total } from '@actual-app/core/shared/wealth/wealthModel';
import { css } from '@emotion/css';

import { Link } from '#components/common/Link';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { balanceColor } from '#util/moneyColor';

import { ChangeFigure } from './ChangeFigure';
import { UnknownCount } from './UnknownCount';
import { classLabel, withMinus } from './wealthLabels';

const tableClass = css({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
  '& th, & td': {
    padding: '6px 0 6px 14px',
    textAlign: 'right',
    fontWeight: 400,
    whiteSpace: 'nowrap',
  },
  '& tr > :first-child': {
    paddingLeft: 0,
    textAlign: 'left',
    whiteSpace: 'normal',
  },
  '& thead tr > *': { color: theme.pageTextSubdued, fontSize: 12 },
  '& [data-class] > *, & tfoot tr > *': {
    borderTop: `1px solid ${theme.tableBorder}`,
    fontWeight: 600,
  },
  '&[data-narrow]': { fontSize: 12 },
  '&[data-narrow] th, &[data-narrow] td': { paddingLeft: 8 },
  '&[data-narrow] tr > :first-child': { paddingLeft: 0 },
  '& [data-account] > *': { color: theme.pageTextSubdued },
  '& [data-account] > :first-child': { paddingLeft: 14 },
});

/** Every figure of the chart, and the accounts behind each change. */
export function MovementTable({
  movement,
  today,
}: {
  movement: Movement;
  today: string;
}) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const locale = useLocale();
  const { from, to, start, end, change, steps, added, unexplained } = movement;
  const dayName = (date: string) => monthUtils.format(date, 'MMM d', locale);

  // With no start there is nothing to say: the account came later.
  const balance = (value: number | null, missing: string) => (
    <span
      style={{
        ...styles.tnum,
        color: value === null ? theme.pageTextSubdued : balanceColor(value),
      }}
    >
      {value === null ? (
        missing
      ) : (
        <PrivacyFilter>{withMinus(format(value, 'financial'))}</PrivacyFilter>
      )}
    </span>
  );
  const startText = (unknown: number) => (unknown > 0 ? t('unknown') : '–');
  const changeText = (value: number | null) =>
    value === null ? t('unknown') : <ChangeFigure amount={value} />;
  const figures = (first: ReactNode, moved: ReactNode, last: ReactNode) => (
    <>
      <td>{first}</td>
      <td>{moved}</td>
      <td>{last}</td>
    </>
  );
  const total = (figure: Total) => (
    <>
      {changeText(figure.value)}
      <UnknownCount total={figure} />
    </>
  );

  return (
    <table
      className={tableClass}
      data-narrow={isNarrowWidth || undefined}
      aria-label={t('Changes by account')}
    >
      <thead>
        <tr>
          <td />
          {figures(
            dayName(from),
            t('Change'),
            to === today ? t('Today') : dayName(to),
          )}
        </tr>
      </thead>
      {steps.map(step => (
        <tbody key={step.class}>
          <tr data-class>
            <th scope="row">{classLabel(t, step.class)}</th>
            {figures(
              balance(step.start.value, startText(step.start.unknown)),
              total(step.change),
              balance(step.end.value, t('unknown')),
            )}
          </tr>
          {step.accounts.map(entry => (
            <tr key={entry.account.id} data-account>
              <th scope="row">
                <Link
                  variant="internal"
                  to={`/accounts/${entry.account.id}`}
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  {entry.account.name}
                </Link>
              </th>
              {figures(
                balance(entry.start, startText(hasUnknownStart(entry) ? 1 : 0)),
                total(entry.change),
                balance(entry.end, t('unknown')),
              )}
            </tr>
          ))}
        </tbody>
      ))}
      <tfoot>
        {[
          { label: t('First counted'), value: added.value },
          { label: t('Unexplained'), value: unexplained.value },
        ]
          .filter(({ value }) => value !== 0)
          .map(({ label, value }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {figures(
                null,
                <ChangeFigure
                  amount={value}
                  style={{ color: theme.pageTextSubdued }}
                />,
                null,
              )}
            </tr>
          ))}
        <tr>
          <th scope="row">
            <Trans>Net worth</Trans>
          </th>
          {figures(
            balance(start, startText(movement.isStartUnknown ? 1 : 0)),
            total(change),
            balance(end, t('unknown')),
          )}
        </tr>
      </tfoot>
    </table>
  );
}
