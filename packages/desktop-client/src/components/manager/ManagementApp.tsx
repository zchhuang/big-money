import React, { useEffect } from 'react';
import { Trans } from 'react-i18next';
import { Navigate, Route, Routes } from 'react-router';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { tokens } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';

import { setAppState } from '#app/appSlice';
import { AppBackground } from '#components/AppBackground';
import { LoggedInUser } from '#components/LoggedInUser';
import { Notifications } from '#components/Notifications';
import {
  useServerURL,
  useServerVersion,
  useSetServerURL,
} from '#components/ServerContext';
import { useMetaThemeColor } from '#hooks/useMetaThemeColor';
import { useDispatch, useSelector } from '#redux';
import { loggedIn } from '#users/usersSlice';

import { AccountHome } from './AccountHome';
import { BudgetFileSelection } from './BudgetFileSelection';
import { ConfigServer } from './ConfigServer';
import { DevDemo } from './DevDemo';
import { devDemoRoute } from './devDemoRoute';
import { DevLocalMode } from './DevLocalMode';
import { ServerURL } from './ServerURL';
import {
  getAccountServerURL,
  isLocalModeAllowed,
  shouldReturnToAccountServer,
} from './subscribe/accountServer';
import { ChangePassword } from './subscribe/ChangePassword';
import { Error } from './subscribe/Error';
import { InviteSomeone } from './subscribe/InviteSomeone';
import { Login } from './subscribe/Login';
import { SignUp } from './subscribe/SignUp';
import { WelcomeScreen } from './WelcomeScreen';

function Version() {
  const version = useServerVersion();

  return (
    <Text
      style={{
        color: theme.pageTextSubdued,
        ':hover': { color: theme.pageText },
        margin: 15,
        marginLeft: 17,
        [`@media (min-width: ${tokens.breakpoint_small})`]: {
          position: 'absolute',
          bottom: 0,
          right: 0,
          marginLeft: 15,
          marginRight: 17,
          zIndex: 5001,
        },
      }}
    >
      <Trans>
        App: v{{ appVersion: window.Actual.ACTUAL_VERSION }} | Server:{' '}
        {{ serverVersion: version }}
      </Trans>
    </Text>
  );
}

export function ManagementApp() {
  useMetaThemeColor(theme.mobileConfigServerViewTheme);

  const files = useSelector(state => state.budgetfiles.allFiles);
  const isLoading = useSelector(state => state.app.loadingText !== null);
  const userData = useSelector(state => state.user.data);
  // The welcome, demo and server-choice screens are developer and test
  // tools; see isLocalModeAllowed. With a server, the account's home opens
  // its budget.
  const localModeAllowed = isLocalModeAllowed();
  const serverURL = useServerURL();
  const isDevBuild = Boolean(import.meta.env.DEV);

  const managerHasInitialized = useSelector(
    state => state.app.managerHasInitialized,
  );

  const dispatch = useDispatch();
  const setServerURL = useSetServerURL();

  // runs on mount only
  useEffect(() => {
    async function fetchData() {
      // Outside local mode, a browser left in local mode gets Log in.
      if (
        shouldReturnToAccountServer({
          storedURL: await send('get-server-url'),
          didBootstrap: await send('get-did-bootstrap'),
        })
      ) {
        await setServerURL(getAccountServerURL(), { validate: false });
      }
      await dispatch(loggedIn());
      dispatch(setAppState({ managerHasInitialized: true }));
    }

    void fetchData();
  }, [dispatch, setServerURL]);

  return (
    <View style={{ height: '100%', color: theme.pageText }}>
      <AppBackground />
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 40,
          WebkitAppRegion: 'drag',
        }}
      />
      <View
        style={{
          position: 'absolute',
          bottom: 40,
          right: 15,
        }}
      >
        <Notifications
          style={{
            position: 'relative',
            left: 'initial',
            right: 'initial',
          }}
        />
      </View>

      {managerHasInitialized && !isLoading && (
        <View
          style={{
            alignItems: 'center',
            bottom: 0,
            justifyContent: 'center',
            left: 0,
            padding: 20,
            position: 'absolute',
            right: 0,
            top: 0,
          }}
        >
          {userData && files ? (
            <>
              <Routes>
                {localModeAllowed && (
                  <Route path="/config-server" element={<ConfigServer />} />
                )}

                <Route path="/change-password" element={<ChangePassword />} />
                <Route path="/invite" element={<InviteSomeone />} />
                {devDemoRoute(<DevDemo />)}
                {isDevBuild && (
                  <Route path="/dev/local" element={<DevLocalMode enable />} />
                )}
                {isDevBuild && (
                  <Route
                    path="/dev/server"
                    element={<DevLocalMode enable={false} />}
                  />
                )}
                {serverURL ? (
                  <Route path="/" element={<AccountHome />} />
                ) : files && files.length > 0 ? (
                  <Route path="/" element={<BudgetFileSelection />} />
                ) : (
                  <Route path="/" element={<WelcomeScreen />} />
                )}

                {/* Redirect all other pages to this route */}
                <Route path="/*" element={<Navigate to="/" />} />
              </Routes>

              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  padding: '6px 10px',
                  zIndex: 4000,
                }}
              >
                <Routes>
                  <Route path="/config-server" element={null} />
                  <Route
                    path="/*"
                    element={
                      <LoggedInUser
                        hideIfNoServer
                        style={{ padding: '4px 7px' }}
                      />
                    }
                  />
                </Routes>
              </View>
            </>
          ) : (
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<SignUp />} />
              <Route path="/error" element={<Error />} />
              {/* Signed in, the budget list is still loading: wait for it
                  instead of leaving `/dev/demo`. */}
              {userData && devDemoRoute(null)}
              {localModeAllowed && (
                <Route path="/config-server" element={<ConfigServer />} />
              )}
              {isDevBuild && (
                <Route path="/dev/local" element={<DevLocalMode enable />} />
              )}
              {isDevBuild && (
                <Route
                  path="/dev/server"
                  element={<DevLocalMode enable={false} />}
                />
              )}

              {/* Redirect all other pages to this route */}
              <Route path="/*" element={<Navigate to="/login" replace />} />
            </Routes>
          )}
        </View>
      )}

      {managerHasInitialized &&
        !isLoading &&
        localModeAllowed &&
        !serverURL && (
          <Routes>
            <Route path="/config-server" element={null} />
            <Route path="/*" element={<ServerURL />} />
          </Routes>
        )}
      <Version />
    </View>
  );
}
