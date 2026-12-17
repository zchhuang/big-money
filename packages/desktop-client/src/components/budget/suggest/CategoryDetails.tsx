import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { CategorySuggestion } from '@actual-app/core/shared/suggested-budget/models';

import { useLocale } from '#hooks/useLocale';

import { CategoryChart } from './CategoryChart';
import { CategoryLead } from './CategoryLead';
import { OutOfLineMonth } from './OutOfLineMonth';
import { PaymentLine } from './PaymentLine';

type CategoryDetailsProps = {
  category: CategorySuggestion;
  month: string;
  onCount: (id: string, isCounted: boolean) => void;
};

/** What a category usually costs, what did not fit, and what is coming. */
export function CategoryDetails({
  category,
  month,
  onCount,
}: CategoryDetailsProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const { months, usual, oneOffs, scheduled } = category;
  const outOfLine = [...new Set(oneOffs.map(entry => entry.month))];

  return (
    <View style={{ gap: 14 }}>
      <p style={{ margin: 0, lineHeight: 1.45 }}>
        <CategoryLead category={category} />
      </p>
      {months.length > 0 && <CategoryChart months={months} usual={usual} />}
      {outOfLine.map(entry => (
        <OutOfLineMonth
          key={entry}
          month={entry}
          months={months}
          oneOffs={oneOffs.filter(oneOff => oneOff.month === entry)}
          onCount={onCount}
        />
      ))}
      {scheduled.length > 0 && (
        <section
          style={{
            paddingTop: 12,
            borderTop: `1px solid ${theme.tableBorder}`,
          }}
        >
          <h4 style={{ margin: '0 0 6px', fontSize: 14, fontWeight: 600 }}>
            {t('Scheduled in {{month}}', {
              month: monthUtils.format(month, 'MMMM', locale),
            })}
          </h4>
          {scheduled.map(({ scheduleId, name, date, amount }) => (
            <PaymentLine
              key={`${scheduleId}/${date}`}
              name={name ?? t('A scheduled payment')}
              date={date}
              amount={amount}
            />
          ))}
        </section>
      )}
    </View>
  );
}
