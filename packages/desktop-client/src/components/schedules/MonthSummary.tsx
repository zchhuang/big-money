import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type { ScheduleMonth } from '@actual-app/core/shared/schedule-month';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';

import type { ExpectedRow } from './expectedRows';
import type { ScheduleText } from './useScheduleText';

type MonthSummaryProps = {
  figures: ScheduleMonth;
  rows: ExpectedRow[];
  text: ScheduleText;
};

/** What the month still costs, whatever the filters below it say. */
export function MonthSummary({ figures, rows, text }: MonthSummaryProps) {
  const { t } = useTranslation();
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const { left, paid, overdue, toCome } = figures;
  const month = text.monthName(figures.month);
  const allAmount = left.amount + paid.amount;
  const isKnown = left.unknownCount + paid.unknownCount === 0;
  const share =
    isKnown && allAmount < 0
      ? Math.min(1, Math.max(0, paid.amount / allAmount))
      : null;

  const isAhead = ({ group, flow, occurrences }: ExpectedRow) =>
    group !== 'paid' &&
    group !== 'unmatched' &&
    occurrences.every(({ state }) => state !== 'overdue') &&
    flow !== 'income';
  const next = rows.find(isAhead);
  const nextIncome = rows.find(
    ({ flow, group, date }) =>
      flow === 'income' &&
      group !== 'paid' &&
      group !== 'unmatched' &&
      date?.startsWith(figures.month),
  );

  const paidText =
    left.count + paid.count === 0
      ? t('Nothing expected this month')
      : share == null
        ? t('{{paid}} already paid', {
            paid: text.total(paid, { isSigned: false }),
          })
        : t('{{paid}} of {{all}} already paid', {
            paid: text.total(paid, { isSigned: false }),
            all: text.total(
              {
                amount: allAmount,
                count: left.count + paid.count,
                isAbout: left.isAbout || paid.isAbout,
                unknownCount: 0,
              },
              { isSigned: false },
            ),
          });

  const bar = share != null && (
    <span
      role="img"
      aria-label={t('{{percent}}% of this month paid', {
        percent: Math.round(share * 100),
      })}
      style={{
        display: 'block',
        height: 4,
        marginTop: 8,
        borderRadius: 2,
        overflow: 'hidden',
        backgroundColor: theme.tableBorder,
      }}
    >
      <span
        style={{
          display: 'block',
          height: 4,
          width: `${share * 100}%`,
          backgroundColor: theme.pageText,
        }}
      />
    </span>
  );

  const leftTitle = t('Still to pay in {{month}}', { month });
  const leftText = text.total(left, { isSigned: false });

  if (isNarrowWidth) {
    return (
      <section aria-label={leftTitle} style={{ padding: '0 14px' }}>
        <Subdued>{leftTitle}</Subdued>
        <FinancialText
          as="div"
          data-testid="still-to-pay"
          style={{
            fontSize: 30,
            fontWeight: 600,
            letterSpacing: '-.03em',
            lineHeight: 1.15,
          }}
        >
          <PrivacyFilter>{leftText}</PrivacyFilter>
        </FinancialText>
        <Subdued>
          <PrivacyFilter>{paidText}</PrivacyFilter>
        </Subdued>
        {bar}
        {toCome.count > 0 && (
          <Subdued style={{ marginTop: 8 }}>
            <PrivacyFilter>
              {t('{{amount}} still to come in', { amount: text.total(toCome) })}
            </PrivacyFilter>
          </Subdued>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label={t('{{month}} so far', { month })}
      style={{
        display: 'grid',
        gridTemplateColumns: atLeastMediumWidth
          ? '1.5fr 1.3fr 1fr 1fr'
          : '1fr 1fr',
        gap: 1,
        flexShrink: 0,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        overflow: 'hidden',
        backgroundColor: theme.tableBorder,
      }}
    >
      <Figure
        title={leftTitle}
        value={<PrivacyFilter>{leftText}</PrivacyFilter>}
        testId="still-to-pay"
        note={
          <>
            {left.count > 0 &&
              `${t('{{count}} payments', {
                count: left.count,
                defaultValue_one: '{{count}} payment',
              })} · `}
            <PrivacyFilter>{paidText}</PrivacyFilter>
          </>
        }
      >
        {bar}
      </Figure>
      <Figure
        title={t('Next due')}
        value={next ? text.name(next) : t('Nothing')}
        note={
          next && (
            <>
              {text.state(next)} ·{' '}
              <PrivacyFilter>
                {text.amount(next.amount, next.isAbout)}
              </PrivacyFilter>
            </>
          )
        }
      />
      <Figure
        title={t('Overdue')}
        value={<PrivacyFilter>{text.total(overdue)}</PrivacyFilter>}
        color={overdue.count > 0 ? theme.numberNegative : undefined}
        note={
          overdue.count > 0
            ? t('{{count}} payments', {
                count: overdue.count,
                defaultValue_one: '{{count}} payment',
              })
            : t('Nothing overdue')
        }
      />
      <Figure
        title={t('Still to come in')}
        value={<PrivacyFilter>{text.total(toCome)}</PrivacyFilter>}
        color={toCome.amount > 0 ? theme.numberPositive : undefined}
        note={
          toCome.count === 0 ? (
            <Trans>Nothing expected</Trans>
          ) : (
            nextIncome?.date != null &&
            `${text.name(nextIncome)} · ${text.day(nextIncome.date)}`
          )
        }
      />
    </section>
  );
}

type FigureProps = {
  title: string;
  value: ReactNode;
  note: ReactNode;
  color?: string;
  testId?: string;
  children?: ReactNode;
};

function Figure({ title, value, note, color, testId, children }: FigureProps) {
  return (
    <div
      style={{
        minWidth: 0,
        padding: '12px 16px',
        backgroundColor: theme.tableBackground,
      }}
    >
      <Subdued>{title}</Subdued>
      <FinancialText
        as="div"
        data-testid={testId}
        title={typeof value === 'string' ? value : undefined}
        style={{
          ...styles.ellipsisText,
          fontSize: 22,
          fontWeight: 500,
          lineHeight: 1.3,
          color,
        }}
      >
        {value}
      </FinancialText>
      <Subdued>{note}</Subdued>
      {children}
    </div>
  );
}

function Subdued({
  children,
  style,
}: {
  children: ReactNode;
  style?: { marginTop?: number };
}) {
  return (
    <FinancialText
      as="div"
      style={{ fontSize: 12, color: theme.pageTextSubdued, ...style }}
    >
      {children}
    </FinancialText>
  );
}
