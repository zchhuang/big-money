import { isElectron } from '@actual-app/core/shared/environment';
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

/**
 * Budgeting without a server is a developer tool: the dev build and
 * Playwright runs fall back to it when no server answers, and keep the old
 * server-choice screen. Production builds never offer it.
 */
export function isLocalModeAllowed(): boolean {
  return Boolean(import.meta.env.DEV) || Platform.isPlaywright;
}
