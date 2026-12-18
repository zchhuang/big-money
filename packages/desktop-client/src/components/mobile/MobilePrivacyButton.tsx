import React from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgViewHide, SvgViewShow } from '@actual-app/components/icons/v2';

import { useSyncedPref } from '#hooks/useSyncedPref';

/**
 * The phone's privacy switch, the last thing on the right of a main page's
 * header. An open eye while amounts show, a struck eye while they are hidden.
 */
export function MobilePrivacyButton() {
  const { t } = useTranslation();
  const [isPrivacyEnabledPref, setPrivacyEnabledPref] =
    useSyncedPref('isPrivacyEnabled');
  const isPrivacyEnabled = String(isPrivacyEnabledPref) === 'true';

  return (
    <Button
      variant="bare"
      aria-label={
        isPrivacyEnabled ? t('Disable privacy mode') : t('Enable privacy mode')
      }
      style={{ margin: 10 }}
      onPress={() => setPrivacyEnabledPref(String(!isPrivacyEnabled))}
    >
      {isPrivacyEnabled ? (
        <SvgViewHide width={20} height={20} />
      ) : (
        <SvgViewShow width={20} height={20} />
      )}
    </Button>
  );
}
