import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { css } from '@emotion/css';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { changeColor } from '#util/moneyColor';

import { ExpectedList } from './ExpectedList';
import { getGroupTotals } from './expectedRows';
import type { ExpectedRow } from './expectedRows';
import { ExpectedTableRow } from './ExpectedTableRow';
import type { ScheduleText } from './useScheduleText';

const ACTIONS_WIDTH = 148;

const tableClass = css({
  width: '100%',
  tableLayout: 'fixed',
  borderCollapse: 'separate',
  borderSpacing: 0,
  border: `1px solid ${theme.tableBorder}`,
  borderRadius: 6,
  backgroundColor: theme.tableBackground,
  '& tbody th, & tbody td': {
    padding: '8px 0 8px 14px',
    fontWeight: 400,
    textAlign: 'left',
  },
  '& tbody td:last-child': { paddingRight: 8 },
  '& tbody tr + tr > *': { borderTop: `1px solid ${theme.tableBorder}` },
  '& tbody tr': { cursor: 'pointer' },
  '& tbody tr:hover': { backgroundColor: theme.tableRowBackgroundHover },
});

type ExpectedGroupProps = {
  title: string;
  rows: ExpectedRow[];
  text: ScheduleText;
  /** Says what the rows are, when the title is not enough. */
  note?: ReactNode;
  /** Left out where the rows are not one period's worth of payments. */
  hasTotal?: boolean;
  /** Starts closed, behind its title. */
  isFolded?: boolean;
  /** Rows without columns, for where there is less room than the screen has. */
  isCompact?: boolean;
  isWhole?: boolean;
};

/** One part of the list, under its title and what it adds up to. */
export function ExpectedGroup({
  title,
  rows,
  text,
  note,
  hasTotal = true,
  isFolded = false,
  isCompact = false,
  isWhole = false,
}: ExpectedGroupProps) {
  const headingId = useId();
  const { atLeastMediumWidth, isNarrowWidth } = useResponsive();
  const [isOpened, setIsOpened] = useState(false);
  const isOpen = !isFolded || isOpened;
  const hasColumns = atLeastMediumWidth && !isCompact;
  const { payments, income } = getGroupTotals(rows);

  return (
    <section aria-labelledby={headingId} style={{ flexShrink: 0 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          columnGap: 10,
          padding: '0 14px 8px',
        }}
      >
        <h2
          id={headingId}
          style={{
            margin: 0,
            fontSize: isNarrowWidth ? 15 : 16,
            fontWeight: 600,
          }}
        >
          {title}{' '}
          <span
            style={{
              fontSize: 12,
              fontWeight: 400,
              color: theme.pageTextSubdued,
            }}
          >
            {rows.length}
          </span>
        </h2>
        {isFolded && (
          <Button
            variant="bare"
            aria-expanded={isOpen}
            aria-describedby={headingId}
            style={{
              textDecoration: 'underline',
              textUnderlineOffset: 3,
              minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
            }}
            onPress={() => setIsOpened(!isOpened)}
          >
            {isOpened ? <Trans>Hide</Trans> : <Trans>Show</Trans>}
          </Button>
        )}
        {hasTotal && (
          <FinancialText
            data-testid="group-total"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              gap: '0 12px',
              marginLeft: 'auto',
              // Over the amounts, not the buttons beside them.
              marginRight: hasColumns ? ACTIONS_WIDTH - 14 : 0,
              fontWeight: 600,
            }}
          >
            {[payments, income]
              .filter(({ count }) => count > 0)
              .map((total, index) => (
                <span key={index} style={{ color: changeColor(total.amount) }}>
                  <PrivacyFilter>{text.total(total)}</PrivacyFilter>
                </span>
              ))}
          </FinancialText>
        )}
      </div>
      {note && (
        <p
          style={{
            margin: '0 14px 8px',
            maxWidth: '70ch',
            color: theme.pageTextSubdued,
          }}
        >
          {note}
        </p>
      )}
      {isOpen &&
        rows.length > 0 &&
        (hasColumns ? (
          <table aria-labelledby={headingId} className={tableClass}>
            <colgroup>
              <col style={{ width: 118 }} />
              <col />
              <col style={{ width: 190 }} />
              <col style={{ width: 136 }} />
              <col style={{ width: 150 }} />
              <col style={{ width: ACTIONS_WIDTH }} />
            </colgroup>
            <thead style={styles.visuallyHidden}>
              <tr>
                <th scope="col">
                  <Trans>Date</Trans>
                </th>
                <th scope="col">
                  <Trans>Payment</Trans>
                </th>
                <th scope="col">
                  <Trans>Kind</Trans>
                </th>
                <th scope="col">
                  <Trans>State</Trans>
                </th>
                <th scope="col">
                  <Trans>Amount</Trans>
                </th>
                <th scope="col">
                  <Trans>Actions</Trans>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <ExpectedTableRow key={row.key} row={row} text={text} />
              ))}
            </tbody>
          </table>
        ) : (
          <ExpectedList
            labelledBy={headingId}
            rows={rows}
            text={text}
            isWhole={isWhole}
          />
        ))}
    </section>
  );
}
