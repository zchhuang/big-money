import { useTranslation } from 'react-i18next';

import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

export function PortfolioLoading() {
  const { t } = useTranslation();
  return (
    <View style={{ alignItems: 'center', padding: 30 }}>
      <AnimatedLoading
        aria-label={t('Loading portfolio')}
        style={{
          width: 20,
          height: 20,
          color: theme.pageTextDark,
          ...styles.delayedFadeIn,
        }}
      />
    </View>
  );
}
