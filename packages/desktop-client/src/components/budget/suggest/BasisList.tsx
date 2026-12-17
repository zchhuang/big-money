import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { SuggestedBudget } from '@actual-app/core/shared/suggested-budget/models';

import { PortfolioLink as TextLink } from '#components/portfolio/PortfolioLink';
import { useLocale } from '#hooks/useLocale';

import { WholeAmount } from './WholeAmount';

type BasisListProps = {
  suggestion: SuggestedBudget;
  accountNames: ReadonlyMap<string, string>;
  isWithoutBills: boolean;
};

/** What the figures rest on, and what is missing from them. */
export function BasisList({
  suggestion: { coverage, months, uncategorized, unplaced },
  accountNames,
  isWithoutBills,
}: BasisListProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const name = (month: string) => monthUtils.format(month, 'MMMM', locale);
  const { full, partial } = coverage;
  const running = months.find(({ kind }) => kind === 'soFar');

  const facts: Array<{
    key: string;
    title: ReactNode;
    text?: ReactNode;
    needsYou?: boolean;
  }> = [
    full.length > 0 && {
      key: 'full',
      title:
        full.length === 1
          ? t('One full month, {{month}}', { month: name(full[0]) })
          : t('{{count}} full months, {{first}} to {{last}}', {
              count: full.length,
              first: name(full[0]),
              last: name(full[full.length - 1]),
            }),
    },
    partial && {
      key: 'partial',
      title: t('{{month}} is left out', { month: name(partial.month) }),
      text: t('{{account}} starts on {{date}}, so the month is incomplete.', {
        account: accountNames.get(partial.account) ?? t('An account'),
        date: monthUtils.format(partial.start, 'MMMM d', locale),
      }),
    },
    running && {
      key: 'running',
      title: t('{{month}} is left out', { month: name(running.month) }),
      text: t('It is not over yet.'),
    },
    uncategorized.count > 0 && {
      key: 'uncategorized',
      needsYou: true,
      title: (
        <Trans>
          About <WholeAmount value={uncategorized.perMonth} /> a month has no
          category
        </Trans>
      ),
      text: (
        <>
          <Trans>So these amounts are too low.</Trans>{' '}
          <TextLink to="/review">
            {uncategorized.count === 1
              ? t('Review one transaction')
              : t('Review {{count}} transactions', {
                  count: uncategorized.count,
                })}
          </TextLink>
        </>
      ),
    },
    isWithoutBills && {
      key: 'no-bills',
      needsYou: true,
      title: t('Scheduled payments could not be read'),
      text: t('None is counted here.'),
    },
    unplaced.length > 0 && {
      key: 'unplaced',
      needsYou: true,
      title:
        unplaced.length === 1
          ? t('One scheduled payment has no category')
          : t('{{count}} scheduled payments have no category', {
              count: unplaced.length,
            }),
      text: (
        <>
          {unplaced.map(({ scheduleId, date, name: payment, amount }) => (
            <span key={`${scheduleId}/${date}`}>
              {payment ?? t('No name')} <WholeAmount value={amount} />
              {'. '}
            </span>
          ))}
          <TextLink to="/schedules">
            <Trans>Open Schedules</Trans>
          </TextLink>
        </>
      ),
    },
    {
      key: 'not-counted',
      title: t('Not counted as spending'),
      text: t(
        'Moves between accounts in your budget, such as paying a card. Refunds are taken off.',
      ),
    },
  ].filter(fact => !!fact);

  return (
    <View role="region" aria-label={t('What this is based on')}>
      <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 600 }}>
        <Trans>What this is based on</Trans>
      </h3>
      <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
        {facts.map(({ key, title, text, needsYou }) => (
          <li
            key={key}
            style={{
              padding: '8px 0',
              borderTop: `1px solid ${theme.tableBorder}`,
              color: needsYou ? theme.warningText : undefined,
            }}
          >
            {title}
            {text && (
              <div
                style={{
                  marginTop: 2,
                  fontSize: 12,
                  lineHeight: 1.4,
                  color: theme.pageTextSubdued,
                }}
              >
                {text}
              </div>
            )}
          </li>
        ))}
      </ul>
    </View>
  );
}
