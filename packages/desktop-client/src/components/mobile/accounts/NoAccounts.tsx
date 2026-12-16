import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgPiggyBank } from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';

/** Instead of the list, in a budget without accounts. */
export function NoAccounts({ onAddAccount }: { onAddAccount: () => void }) {
  return (
    <View
      style={{
        minHeight: `calc(100vh - ${MOBILE_NAV_HEIGHT}px - 140px)`,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 30,
        gap: 15,
      }}
    >
      <SvgPiggyBank
        width={70}
        height={70}
        style={{ color: theme.pageTextSubdued }}
      />
      <Text
        style={{
          ...styles.largeText,
          fontWeight: 600,
          textAlign: 'center',
        }}
      >
        <Trans>Add your first account</Trans>
      </Text>
      <Text
        style={{
          ...styles.text,
          textAlign: 'center',
          color: theme.pageTextLight,
          lineHeight: 1.5,
          maxWidth: 340,
        }}
      >
        <Trans>
          Accounts hold your transactions, like everyday spending, savings,
          credit cards, or cash. Add one to start tracking your money.
        </Trans>
      </Text>
      <Button
        variant="primary"
        style={{
          padding: '12px 20px',
          fontSize: 15,
          minHeight: styles.mobileMinHeight,
          marginTop: 10,
        }}
        onPress={onAddAccount}
      >
        <Trans>Add account</Trans>
      </Button>
    </View>
  );
}
