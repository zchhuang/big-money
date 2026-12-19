import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';

import { Button, ButtonWithLoading } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type SetupBarProps = {
  status: ReactNode;
  next: ReactNode;
  /** The last step's press, the one that writes: gold, and only there. */
  isFinal: boolean;
  isWorking: boolean;
  onBack: (() => void) | null;
  onCancel: () => void;
  onNext: () => void;
};

/** Where the steps go from: back, and on. Where the tabs are on a phone. */
export function SetupBar({
  status,
  next,
  isFinal,
  isWorking,
  onBack,
  onCancel,
  onNext,
}: SetupBarProps) {
  const { isNarrowWidth } = useResponsive();
  const button = {
    flex: isNarrowWidth ? 1 : undefined,
    minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
  };
  return (
    <View
      style={{
        position: 'sticky',
        bottom: 0,
        zIndex: 2,
        flexShrink: 0,
        flexDirection: isNarrowWidth ? 'column' : 'row',
        alignItems: isNarrowWidth ? 'stretch' : 'center',
        gap: isNarrowWidth ? 8 : 20,
        margin: isNarrowWidth ? '0 -10px' : undefined,
        padding: isNarrowWidth
          ? '10px 12px calc(10px + env(safe-area-inset-bottom))'
          : '11px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderWidth: isNarrowWidth ? '1px 0 0' : 1,
        borderRadius: isNarrowWidth ? 0 : 6,
        backgroundColor: theme.tableBackground,
      }}
    >
      <span style={{ color: theme.pageTextSubdued }}>{status}</span>
      <View
        style={{
          flexDirection: 'row',
          gap: 8,
          marginLeft: isNarrowWidth ? undefined : 'auto',
        }}
      >
        {onBack ? (
          <Button onPress={onBack} style={button}>
            <Trans>Back</Trans>
          </Button>
        ) : (
          <Button onPress={onCancel} style={button}>
            <Trans>Cancel</Trans>
          </Button>
        )}
        <ButtonWithLoading
          variant={isFinal ? 'primary' : 'normal'}
          isLoading={isWorking}
          onPress={onNext}
          style={button}
        >
          {next}
        </ButtonWithLoading>
      </View>
    </View>
  );
}
