import {
  isElectron,
  isNonProductionEnvironment,
} from '@actual-app/core/shared/environment';
import * as Platform from '@actual-app/core/shared/platform';

// The desktop app has no page origin to fall back on.
const DESKTOP_DEFAULT_SERVER_URL = 'http://localhost:5006';

/**
 * Big Money talks to one server, chosen at build time: the configured URL,
 * else the page's own origin (the server serves the web app). There is no
 * server-choice screen.
 */
export function getAccountServerURL(): string {
  const configured: string | undefined = import.meta.env
    .REACT_APP_BIG_MONEY_SERVER_URL;
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  if (isElectron()) {
    return DESKTOP_DEFAULT_SERVER_URL;
  }
  return window.location.origin;
}

const LOCAL_MODE_KEY = 'big-money-dev-local-mode';

/**
 * Whether a developer opened `/dev/local` in this browser to budget without
 * a server (the welcome screen and its demo). Only a dev build honors it.
 */
export function isLocalModeRequested(): boolean {
  return (
    Boolean(import.meta.env.DEV) &&
    globalThis.localStorage?.getItem(LOCAL_MODE_KEY) === '1'
  );
}

export function setLocalModeRequested(requested: boolean) {
  if (requested) {
    globalThis.localStorage?.setItem(LOCAL_MODE_KEY, '1');
  } else {
    globalThis.localStorage?.removeItem(LOCAL_MODE_KEY);
  }
}

/**
 * Budgeting without a server is a developer and test tool, never the normal
 * path: Playwright runs against a dev or test build fall back to it, and a dev
 * build uses it only after `/dev/local`. It brings back the welcome screen
 * (with "Try the demo") and the server-choice screen.
 */
export function isLocalModeAllowed(): boolean {
  // The Playwright check reads the user agent, which anyone can set, so it
  // counts only in dev and test builds (the e2e build sets REACT_APP_NETLIFY).
  return (
    (Platform.isPlaywright && isNonProductionEnvironment()) ||
    isLocalModeRequested()
  );
}

/**
 * True when this browser once chose to budget without a server (Actual's old
 * "Don't use a server", or `/dev/local`) but local mode is not allowed now.
 * Such a browser counts as signed in locally, so the app must point it back
 * at the account server to show Log in.
 */
export function shouldReturnToAccountServer({
  storedURL,
  didBootstrap,
}: {
  storedURL: string | null;
  didBootstrap: boolean;
}): boolean {
  return !isLocalModeAllowed() && storedURL == null && didBootstrap;
}
