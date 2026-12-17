import { useTranslation } from 'react-i18next';

import type { Total } from '@actual-app/core/shared/wealth/wealthModel';

import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useFormat } from '#hooks/useFormat';
import { balanceColor } from '#util/moneyColor';

import { UnknownCount } from './UnknownCount';
import { withMinus } from './wealthLabels';

/** A total, "unknown" when nothing is known, and how many it leaves out. */
export function TotalFigure({ total }: { total: Total }) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <>
      {total.value === null ? (
        t('unknown')
      ) : (
        <PrivacyFilter>
          <FinancialText style={{ color: balanceColor(total.value) }}>
            {withMinus(format(total.value, 'financial'))}
          </FinancialText>
        </PrivacyFilter>
      )}
      <UnknownCount total={total} />
    </>
  );
}
