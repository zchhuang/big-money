import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Paragraph } from '@actual-app/components/paragraph';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { groupByPerson, isPaidBack } from '@actual-app/core/shared/money-owed';
import { format as formatDate } from '@actual-app/core/shared/months';
import type { MoneyOwedItem } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MobilePageHeader, Page } from '#components/Page';
import { PrivateFigure } from '#components/PrivateFigure';
import { useDateFormat } from '#hooks/useDateFormat';
import { useFormat } from '#hooks/useFormat';
import { pushModal } from '#modals/modalsSlice';
import { useRepayMoneyOwed } from '#money-owed/mutations';
import { moneyOwedQueries } from '#money-owed/queries';
import { useDispatch } from '#redux';

import { MoneyOwedRow } from './MoneyOwedRow';

const panelStyle = {
  backgroundColor: theme.tableBackground,
  border: `1px solid ${theme.tableBorder}`,
  borderRadius: 6,
  overflow: 'hidden',
} as const;

/**
 * Who owes the user money back, by person, with what each still owes; and
 * below, folded away, what has been paid back. Tracking only.
 */
export function MoneyOwedPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const dispatch = useDispatch();
  const format = useFormat();
  const dateFormat = useDateFormat() || 'MM/dd/yyyy';
  const { data: items } = useQuery(moneyOwedQueries.items());
  const repay = useRepayMoneyOwed();
  const [isShowingPaidBack, setIsShowingPaidBack] = useState(false);

  const money = (cents: number) => format(cents, 'financial');
  const date = (day: string) => formatDate(day, dateFormat);
  const people = groupByPerson(items ?? []);
  const paidBack = (items ?? [])
    .filter(isPaidBack)
    .sort((a, b) => (b.repaid_date ?? '').localeCompare(a.repaid_date ?? ''));
  const total = people.reduce((sum, { left }) => sum + left, 0);

  function edit(item: MoneyOwedItem) {
    dispatch(
      pushModal({
        modal: {
          name: 'money-owed',
          options: {
            transactionId: item.id,
            transactionAmount: item.transactionAmount,
            payeeName: item.payee,
          },
        },
      }),
    );
  }
  function renderRow(item: MoneyOwedItem) {
    return (
      <MoneyOwedRow
        key={item.id}
        item={item}
        isNarrow={isNarrowWidth}
        format={money}
        formatDate={date}
        onPaidBack={() => repay.mutate({ id: item.id })}
        onEdit={() => edit(item)}
      />
    );
  }

  const header = isNarrowWidth ? (
    <MobilePageHeader
      title={t('Owed to me')}
      leftContent={<MobileBackButton />}
      privacyToggle
    />
  ) : (
    t('Owed to me')
  );

  let summary;
  if (items === undefined) {
    summary = null;
  } else if (people.length === 0) {
    summary = (
      <View style={{ gap: spacing.sm }}>
        <Text style={{ fontSize: 15 }}>
          <Trans>Nobody owes you anything right now.</Trans>
        </Text>
        <Paragraph style={{ color: theme.pageTextSubdued, margin: 0 }}>
          {isNarrowWidth ? (
            <Trans>To mark a transaction, open it and tap "Owed to me".</Trans>
          ) : (
            <Trans>
              To mark a transaction, right-click it on an account page and
              choose "Owed to me…".
            </Trans>
          )}
        </Paragraph>
      </View>
    );
  } else {
    summary = (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          flexWrap: 'wrap',
          gap: spacing.sm,
          fontSize: 15,
        }}
      >
        <Text>
          <Trans>Still owed to you</Trans>
        </Text>
        <PrivateFigure style={{ fontSize: 22, fontWeight: 600 }}>
          {money(total)}
        </PrivateFigure>
      </View>
    );
  }

  return (
    <Page width="reading" header={header}>
      <View
        style={{
          flexShrink: 0,
          gap: spacing.xl,
          paddingTop: spacing.md,
          paddingBottom: isNarrowWidth ? 140 : spacing.xl,
        }}
      >
        {summary}
        <Text style={{ color: theme.pageTextSubdued, fontSize: 13 }}>
          <Trans>
            Only for your tracking: balances, net worth and the budget are not
            changed.
          </Trans>
        </Text>

        {people.map(({ person, left, records }) => (
          <View
            key={person}
            role="group"
            aria-label={person}
            style={panelStyle}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'baseline',
                padding: `${spacing.md}px ${spacing.lg}px`,
                gap: spacing.md,
              }}
            >
              <Text style={{ flex: 1, fontWeight: 600, fontSize: 15 }}>
                {person}
              </Text>
              <PrivateFigure style={{ fontWeight: 600, fontSize: 15 }}>
                {money(left)}
              </PrivateFigure>
            </View>
            {records.map(renderRow)}
          </View>
        ))}

        {paidBack.length > 0 && (
          <View style={{ gap: spacing.sm }}>
            <Button
              variant="bare"
              aria-expanded={isShowingPaidBack}
              onPress={() => setIsShowingPaidBack(shown => !shown)}
              style={{ alignSelf: 'flex-start', color: theme.pageTextSubdued }}
            >
              {isShowingPaidBack
                ? t('Hide paid back ({{count}})', { count: paidBack.length })
                : t('Paid back ({{count}})', { count: paidBack.length })}
            </Button>
            {isShowingPaidBack && (
              <View style={panelStyle}>{paidBack.map(renderRow)}</View>
            )}
          </View>
        )}
      </View>
    </Page>
  );
}
