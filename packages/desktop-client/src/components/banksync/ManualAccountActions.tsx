import type { CSSProperties } from 'react';
import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

type ManualAccountActionsProps = {
  style?: CSSProperties;
};

/**
 * The secondary way in, below the connections: an account the person keeps
 * by hand, and where a bank file is imported.
 */
export function ManualAccountActions({ style }: ManualAccountActionsProps) {
  const dispatch = useDispatch();
  const { isNarrowWidth } = useResponsive();

  return (
    <View style={{ gap: 8, ...style }}>
      <Text style={{ fontWeight: 600 }}>
        <Trans>Accounts you keep yourself</Trans>
      </Text>
      <Text style={{ color: theme.pageTextSubdued, lineHeight: 1.5 }}>
        <Trans>
          For an account Plaid cannot reach, add it by hand and enter its
          transactions yourself. To bring in a file from your bank (OFX, QFX,
          QIF or CSV), open the account and choose Import.
        </Trans>
      </Text>
      <Button
        size={isNarrowWidth ? 'extra-large' : undefined}
        style={{ alignSelf: 'flex-start' }}
        onPress={() =>
          dispatch(pushModal({ modal: { name: 'add-local-account' } }))
        }
      >
        <Trans>Add an account by hand</Trans>
      </Button>
    </View>
  );
}
