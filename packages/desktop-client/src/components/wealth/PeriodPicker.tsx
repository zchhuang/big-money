import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { ChangePeriod } from '@actual-app/core/shared/wealth/wealthModel';

import { OptionTabs } from '#components/portfolio/OptionTabs';

type PeriodPickerProps = {
  period: ChangePeriod;
  onChange: (period: ChangePeriod) => void;
};

/** Changes over a day, a week or a month. */
export function PeriodPicker({ period, onChange }: PeriodPickerProps) {
  const { t } = useTranslation();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
      }}
    >
      <span
        aria-hidden="true"
        style={{ fontSize: 12, color: theme.pageTextSubdued }}
      >
        <Trans>Changes over</Trans>
      </span>
      <OptionTabs
        label={t('Changes over')}
        options={[
          { value: 'day', label: t('Day') },
          { value: 'week', label: t('Week') },
          { value: 'month', label: t('Month') },
        ]}
        value={period}
        onChange={onChange}
      />
    </View>
  );
}
