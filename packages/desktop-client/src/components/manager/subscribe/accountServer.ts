import { isElectron } from '@actual-app/core/shared/environment';
import { desktopServerURL } from '@actual-app/core/shared/server-url';

/**
 * Big Money talks to one server, the one its owner hosts. On the web that is
 * the page's own origin: the server serves the web app. The desktop app has
 * no origin, so it uses the URL set at build time; its backend is built with
 * the same one. There is no server-choice screen and no budgeting without a
 * server.
 */
export function getAccountServerURL(): string {
  if (!isElectron()) {
    return window.location.origin;
  }
  return desktopServerURL(import.meta.env.REACT_APP_BIG_MONEY_SERVER_URL);
}
