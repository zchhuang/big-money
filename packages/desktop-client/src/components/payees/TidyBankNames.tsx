import { Trans } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

import { Checkbox } from '#components/forms';
import { useSyncedPref } from '#hooks/useSyncedPref';

/** Whether payees get a tidied name or keep the bank's own wording. */
export function TidyBankNames() {
  const [tidyBankNames = 'true', setTidyBankNames] =
    useSyncedPref('tidy-bank-names');

  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
    >
      <Checkbox
        id="tidy-bank-names"
        aria-describedby="tidy-bank-names-example"
        checked={String(tidyBankNames) === 'true'}
        onChange={event => setTidyBankNames(String(event.target.checked))}
      />
      <View>
        <label htmlFor="tidy-bank-names">
          <Trans>Tidy names from your bank</Trans>
        </label>
        <Text
          id="tidy-bank-names-example"
          style={{ ...styles.smallText, color: theme.pageTextSubdued }}
        >
          <Trans>"SQ *BLUE BTL 0423" becomes "Blue Btl"</Trans>
        </Text>
      </View>
    </View>
  );
}
