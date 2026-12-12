import React, { useEffect } from 'react';
import { Trans } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';

import { useSetServerURL } from '#components/ServerContext';
import { useNavigate } from '#hooks/useNavigate';
import { useDispatch } from '#redux';
import { loggedIn } from '#users/usersSlice';

import { setLocalModeRequested } from './subscribe/accountServer';

type DevLocalModeProps = {
  /** True for `/dev/local`, false for `/dev/server`. */
  enable: boolean;
};

/**
 * Dev builds only: `/dev/local` budgets without a server, with the welcome
 * screen and its demo, for screenshots and manual checks. `/dev/server`
 * goes back to Log in and Sign up.
 */
export function DevLocalMode({ enable }: DevLocalModeProps) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const setServerURL = useSetServerURL();

  useEffect(() => {
    let isCancelled = false;

    async function run() {
      setLocalModeRequested(enable);
      // Forget the server or local choice; the next start probes again.
      await setServerURL(null, { validate: false });
      if (isCancelled) {
        return;
      }
      if (enable) {
        await dispatch(loggedIn());
        if (!isCancelled) {
          void navigate('/', { replace: true });
        }
      } else {
        window.location.assign('/');
      }
    }
    void run();

    return () => {
      isCancelled = true;
    };
  }, [dispatch, enable, navigate, setServerURL]);

  return (
    <Text style={{ color: theme.pageTextSubdued }}>
      <Trans>Switching…</Trans>
    </Text>
  );
}
