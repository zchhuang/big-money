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
          }}
        >
          <Trans>
            In development, run yarn start:server-dev and open localhost:5006,
            or open /dev/local to budget without a server.
          </Trans>
        </Text>
      )}
      <Button onPress={onTryAgain} style={{ marginTop: 20 }}>
        <Trans>Try again</Trans>
      </Button>
    </View>
  );
}
