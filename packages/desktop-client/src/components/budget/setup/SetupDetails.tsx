import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { CategoryChart } from '#components/budget/suggest/CategoryChart';
import { WholeAmount } from '#components/budget/suggest/WholeAmount';
import { useLocale } from '#hooks/useLocale';

import { kindOf } from './setupModel';
import type { Choices, SetupCategory } from './setupModel';
import { SetupReason } from './SetupReason';
import { SummaryList } from './SummaryList';
import { useKindLabels } from './useKindLabels';

type SetupDetailsProps = {
  category: SetupCategory;
  choices: Choices;
  /** Absent when there is no Sort step to go back to. */
  onSort?: () => void;
};

const section = {
  paddingTop: 12,
  borderTop: `1px solid ${theme.tableBorder}`,
} as const;
const heading = { margin: '0 0 4px', fontSize: 14, fontWeight: 600 } as const;

/** A category's figures, its months, and what was sorted in it. */
export function SetupDetails({ category, choices, onSort }: SetupDetailsProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const labels = useKindLabels();
  const { usual, months, items } = category;
  const stats = usual && [
    { key: 'average', value: usual.average, label: t('average') },
    { key: 'median', value: usual.median, label: t('median') },
    { key: 'low', value: usual.low, label: t('lowest') },
    { key: 'high', value: usual.high, label: t('highest') },
  ];

  return (
    <View style={{ gap: 14 }}>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>
        <SetupReason category={category} />.
      </p>
      {stats && (
        <View
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 6,
          }}
        >
          {stats.map(({ key, value, label }) => (
            <View
              key={key}
              style={{
                padding: '6px 8px',
                border: `1px solid ${
                  key === 'average' ? theme.pageTextSubdued : theme.tableBorder
                }`,
                borderRadius: 6,
              }}
            >
              <span style={{ fontWeight: 600 }}>
                <WholeAmount value={value} />
              </span>
              <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                {label}
              </span>
            </View>
          ))}
        </View>
      )}
      {months.length > 0 && (
        <section style={section}>
          <h4 style={heading}>
            <Trans count={months.length}>
              The {{ count: months.length }} months
            </Trans>
          </h4>
          <CategoryChart months={months} usual={usual} />
        </section>
      )}
      {items.length > 0 && (
        <section style={section}>
          <h4 style={heading}>
            <Trans>Sorted</Trans>
          </h4>
          <SummaryList
            empty={null}
            rows={items.map(item => ({
              key: item.transactionId,
              name: (
                <>
                  {item.payeeName || t('No payee')},{' '}
                  {monthUtils.format(item.date, 'MMM yyyy', locale)}
                  <br />
                  <span style={{ fontSize: 13, color: theme.pageTextSubdued }}>
                    {item.transactionId in choices
                      ? labels[kindOf(item, choices)]
                      : t('Not sorted yet: {{kind}} assumed', {
                          kind: labels[item.suggested],
                        })}
                  </span>
                </>
              ),
              figure: <WholeAmount value={item.amount} />,
            }))}
          />
          {onSort && (
            <Button
              variant="bare"
              onPress={onSort}
              style={{
                alignSelf: 'flex-start',
                marginTop: 6,
                minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
                textDecoration: 'underline',
                textUnderlineOffset: 3,
              }}
            >
              <Trans>Change in Sort</Trans>
            </Button>
          )}
        </section>
      )}
    </View>
  );
}
