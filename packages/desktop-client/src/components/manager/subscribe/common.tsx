// @ts-strict-ignore
import React, { useEffect, useState } from 'react';

import { theme } from '@actual-app/components/theme';
import { send } from '@actual-app/core/platform/client/connection';

import {
  useSetLoginMethods,
  useSetMultiuserEnabled,
  useSetServerURL,
} from '#components/ServerContext';
import { Wordmark } from '#components/Wordmark';
import { useNavigate } from '#hooks/useNavigate';
import { useDispatch } from '#redux';
import { loggedIn } from '#users/usersSlice';

import {
  getAccountServerURL,
  isLocalModeAllowed,
  isLocalModeRequested,
} from './accountServer';

type AccountServerState =
  | { checked: false }
  | {
      checked: true;
      hasAccounts: boolean;
      needsClaim: boolean;
      needsOperator: boolean;
      inviteRequired: boolean;
    };

/**
 * Points the app at the account server and reports whether it has accounts
 * yet. The log-in and sign-up screens wait for `checked`. When no server
 * answers, the error screen shows; only Playwright runs fall back to
 * budgeting without a server. A dev build goes there only after a developer
 * opened `/dev/local`.
 */
export function useAccountServer(): AccountServerState {
  const [state, setState] = useState<AccountServerState>({ checked: false });
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const setServerURL = useSetServerURL();
  const setMultiuserEnabled = useSetMultiuserEnabled();
  const setLoginMethods = useSetLoginMethods();

  useEffect(() => {
    let isCancelled = false;

    async function switchToLocalMode() {
      await setServerURL(null, { validate: false });
      if (isCancelled) {
        return;
      }
      await dispatch(loggedIn());
      if (!isCancelled) {
        void navigate('/');
      }
    }

    async function run() {
      if (isLocalModeRequested()) {
        await switchToLocalMode();
        return;
      }
      const storedURL = await send('get-server-url');
      if (isCancelled) {
        return;
      }
      const serverURL = getAccountServerURL();
      const localModeAllowed = isLocalModeAllowed();

      // A developer may point the dev build at another server through the
      // old server screen; a production build always uses the fixed one.
      if (storedURL == null || (!localModeAllowed && storedURL !== serverURL)) {
        const probe = await send('subscribe-needs-bootstrap', {
          url: serverURL,
        });
        if (isCancelled) {
          return;
        }
        if ('error' in probe || !probe.hasServer) {
          if (localModeAllowed) {
            await switchToLocalMode();
            return;
          }
          void navigate('/error', {
            state: { error: 'error' in probe ? probe.error : 'no-server' },
          });
          return;
        }
        await setServerURL(serverURL, { validate: false });
        if (isCancelled) {
          return;
        }
      }

      const result = await send('subscribe-needs-bootstrap');
      if (isCancelled) {
        return;
      }
      if ('error' in result || !('hasAccounts' in result)) {
        void navigate('/error', {
          state: { error: 'error' in result ? result.error : 'no-server' },
        });
        return;
      }

      setMultiuserEnabled(result.multiuser);
      setLoginMethods(result.availableLoginMethods);
      setState({
        checked: true,
        hasAccounts: result.hasAccounts,
        needsClaim: result.needsClaim,
        needsOperator: result.needsOperator,
        inviteRequired: result.inviteRequired,
      });
    }
    void run();

    return () => {
      isCancelled = true;
    };
  }, [dispatch, navigate, setLoginMethods, setMultiuserEnabled, setServerURL]);

  return state;
}

type TitleProps = {
  text: string;
};
export function Title({ text }: TitleProps) {
  return (
    <div>
      <Wordmark />
      <h1
        style={{
          fontSize: 30,
          fontWeight: 600,
          color: theme.pageText,
          marginBottom: 20,
        }}
      >
        {text}
      </h1>
    </div>
  );
}
