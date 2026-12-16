import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgSearchAlternate } from '@actual-app/components/icons/v2';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import * as Platform from '@actual-app/core/shared/platform';
import { css } from '@emotion/css';

import { useAppSearch } from './AppSearchProvider';

/** Opens app search from the desktop top bar. */
export function AppSearchButton() {
  const { t } = useTranslation();
  const { openSearch } = useAppSearch();
  const shortcut = Platform.OS === 'mac' ? '⌘K' : 'Ctrl K';

  return (
    <Button
      variant="bare"
      aria-label={t('Search the app')}
      onPress={() => openSearch()}
      className={css({
        flexShrink: 0,
        gap: 8,
        color: theme.pageTextSubdued,
        WebkitAppRegion: 'no-drag',
        '@media (max-width: 1100px)': { '& > span': { display: 'none' } },
      })}
    >
      <SvgSearchAlternate width={13} height={13} />
      <Text>
        <Trans>Search</Trans>
      </Text>
      <Text style={{ fontSize: 12 }}>{shortcut}</Text>
    </Button>
  );
}
