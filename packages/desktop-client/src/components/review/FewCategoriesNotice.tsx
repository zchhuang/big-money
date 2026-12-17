import { Trans } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';

import { Link } from '#components/common/Link';
import { settingPath } from '#components/settings/settingsAnchors';

/** Says why an AI left so much: there was too little to choose from. */
export function FewCategoriesNotice() {
  return (
    <Text style={{ fontSize: 13, color: theme.pageTextSubdued }}>
      <Trans>
        Your budget has only a few spending categories, so AI often finds none
        that fits.
      </Trans>{' '}
      <Link
        variant="internal"
        to={settingPath('standard-categories')}
        style={{ whiteSpace: 'nowrap' }}
      >
        <Trans>See the standard categories</Trans>
      </Link>
    </Text>
  );
}
