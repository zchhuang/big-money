import { useEffect, useRef } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { send } from '@actual-app/core/platform/client/connection';

import { setAppState } from '#app/appSlice';
import { loadAllFiles } from '#budgetfiles/budgetfilesSlice';
import { addNotification } from '#notifications/notificationsSlice';
import { loadPrefs } from '#prefs/prefsSlice';
import { useDispatch } from '#redux';

/**
 * Dev and e2e builds only (see `devDemoRoute`): makes the demo budget, saves
 * it on the server for the signed-in account and opens it, for screenshots,
 * e2e tests and manual checks. With `?portfolio=1` it also loads the
 * invented fixture brokerage into the account's profile, on a server that
 * allows fixture data and has its financial store configured.
 */
export function DevDemo() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const [searchParams] = useSearchParams();
  const withPortfolio = searchParams.get('portfolio') === '1';
  // Once per visit: StrictMode runs the effect twice.
  const hasStarted = useRef(false);

  useEffect(() => {
    if (hasStarted.current) {
      return;
    }
    hasStarted.current = true;

    function notifyFailure(message: string) {
      dispatch(addNotification({ notification: { type: 'error', message } }));
    }

    // The demo is made and saved on the server before the app shows it, so
    // a budget on screen is a finished demo, syncing like any other.
    async function saveOnServer() {
      const upload = await send('upload-budget', {});
      if (upload.error) {
        notifyFailure(
          t('The demo budget was not saved on the server: {{reason}}', {
            reason: upload.error.reason,
          }),
        );
        return;
      }
      // Making the demo leaves sync off; turn it on and sync once.
      const synced = await send('sync-budget');
      if (synced.error) {
        notifyFailure(
          t('The demo budget could not sync with the server: {{reason}}', {
            reason: synced.error.reason,
          }),
        );
      }
    }

    async function run() {
      dispatch(setAppState({ loadingText: t('Making demo...') }));
      await send('create-budget', { testMode: true });
      await saveOnServer();
      if (withPortfolio) {
        const loaded = await send('portfolio-fixture-load');
        if ('error' in loaded) {
          notifyFailure(
            t('The fixture portfolio was not loaded: {{reason}}', {
              reason: loaded.error,
            }),
          );
        }
      }
      await dispatch(loadAllFiles());
      await dispatch(loadPrefs());
      dispatch(setAppState({ loadingText: null }));
    }
    void run();
  }, [dispatch, t, withPortfolio]);

  return (
    <Text style={{ color: theme.pageTextSubdued }}>
      <Trans>Making the demo…</Trans>
    </Text>
  );
}
