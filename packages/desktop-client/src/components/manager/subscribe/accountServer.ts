import { isElectron } from '@actual-app/core/shared/environment';

// The desktop app has no page origin to fall back on.
const DESKTOP_DEFAULT_SERVER_URL = 'http://localhost:5006';

/**
 * Big Money talks to one server, the one its owner hosts. On the web that is
 * the page's own origin: the server serves the web app. The desktop app has
 * no origin, so it uses the URL set at build time. There is no server-choice
 * screen and no budgeting without a server.
 */
export function getAccountServerURL(): string {
  if (!isElectron()) {
    return window.location.origin;
  }
  const configured: string | undefined = import.meta.env
    .REACT_APP_BIG_MONEY_SERVER_URL;
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  return DESKTOP_DEFAULT_SERVER_URL;
}
