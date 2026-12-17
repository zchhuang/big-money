import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  CategorySuggestion,
  OneOff,
} from '@actual-app/core/shared/suggested-budget/models';

import { OptionTabs } from '#components/portfolio/OptionTabs';
import { useLocale } from '#hooks/useLocale';

import { PaymentLine } from './PaymentLine';
import { WholeAmount } from './WholeAmount';

type OutOfLineMonthProps = {
  month: string;
  months: CategorySuggestion['months'];
  oneOffs: OneOff[];
  onCount: (id: string, isCounted: boolean) => void;
};

/** A month that was not usual, and the purchases that made it so. */
export function OutOfLineMonth({
  month,
  months,
  oneOffs,
  onCount,
}: OutOfLineMonthProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const others = months.filter(entry => entry.month !== month);
  const usually =
    others.reduce((total, { spent }) => total + spent, 0) /
    Math.max(1, others.length);
  const spent = months.find(entry => entry.month === month)?.spent ?? 0;
  const name = monthUtils.format(month, 'MMMM', locale);

  return (
    <section
      aria-label={t('{{month}} was out of line', { month: name })}
      style={{ paddingTop: 12, borderTop: `1px solid ${theme.tableBorder}` }}
    >
      <h4 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 600 }}>
        {t('{{month}} was out of line', { month: name })}
      </h4>
      <p style={{ margin: 0, lineHeight: 1.45, color: theme.pageTextSubdued }}>
        <Trans>
          It came to <WholeAmount value={spent} />. The other months average{' '}
          <WholeAmount value={Math.round(usually)} />.
        </Trans>
      </p>
      {oneOffs.map(({ id, payeeName, date, amount, isCounted }) => {
        const payee = payeeName || t('No payee');
        return (
          <View key={id} style={{ gap: 4, marginTop: 8 }}>
            <PaymentLine name={payee} date={date} amount={amount} />
            <View style={{ alignSelf: 'stretch' }}>
              <OptionTabs
                label={t('{{payee}} in a usual month', { payee })}
                options={[
                  { value: 'out', label: t('Leave it out') },
                  { value: 'in', label: t('Count it') },
                ]}
                value={isCounted ? 'in' : 'out'}
                onChange={value => onCount(id, value === 'in')}
              />
            </View>
            <span
              style={{
                fontSize: 12,
                lineHeight: 1.4,
                color: theme.pageTextSubdued,
              }}
            >
              {isCounted ? (
                <Trans>
                  Counted, it adds{' '}
                  <WholeAmount value={Math.round(amount / months.length)} /> to
                  a usual month.
                </Trans>
              ) : (
                <Trans>
                  If it comes back, the month it falls in will go over.
                </Trans>
              )}
            </span>
          </View>
        );
      })}
    </section>
  );
}
