import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';

import { useNavigate } from '#hooks/useNavigate';

/** On a month with nothing budgeted: set it up from past spending. */
export function SetUpFromSpendingButton() {
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  return (
    <Button
      onPress={() => void navigate('/budget/setup')}
      style={{
        minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
      }}
    >
      <Trans>Set up from your spending</Trans>
    </Button>
  );
}
