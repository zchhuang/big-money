// @ts-strict-ignore
import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import { Button } from '@actual-app/components/button';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { TFunction } from 'i18next';

import { useNavigate } from '#hooks/useNavigate';

function getErrorMessage(reason, t: TFunction) {
  switch (reason) {
    case 'network-failure':
    case 'no-server':
      return t('Cannot reach the Big Money server. Check that it is running.');
    case 'parse-failure':
      // Something answered, but not with the server's JSON: another program, a
      // proxy's page, or a development web port with no server behind it.
      return t('What answered at this address is not a Big Money server.');
    default:
      return t('The server returned an error while checking its status.');
  }
}

export function Error() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { error } = (location.state || {}) as { error? };

  function onTryAgain() {
    void navigate('/');
  }

  return (
    <View style={{ alignItems: 'center', color: theme.pageText }}>
      <Text
        style={{
          fontSize: 16,
          color: theme.pageTextDark,
          lineHeight: 1.4,
          textAlign: 'center',
        }}
      >
        {getErrorMessage(error, t)}
      </Text>
      {import.meta.env.DEV && (
        <Text
          style={{
            marginTop: 10,
            color: theme.pageTextSubdued,
            lineHeight: 1.4,
            maxWidth: 480,
            textAlign: 'center',
          }}
        >
          {/* Development copies run beside the real app and look the same. */}
          <Trans>
            This is a development copy of Big Money at{' '}
            {{ address: window.location.host }}, not the app you use. You can
            close this page.
          </Trans>
        </Text>
      )}
      <Button onPress={onTryAgain} style={{ marginTop: 20 }}>
        <Trans>Try again</Trans>
      </Button>
    </View>
  );
}
