// The desktop app has no page origin to fall back on.
const DESKTOP_DEFAULT_SERVER_URL = 'http://localhost:5006';

/**
 * The server the desktop app works with: the URL set at build time
 * (`REACT_APP_BIG_MONEY_SERVER_URL`), or the local default.
 */
export function desktopServerURL(configured: string | undefined): string {
  return configured
    ? normalizeServerURL(configured)
    : DESKTOP_DEFAULT_SERVER_URL;
}

/**
 * One spelling per server: lowercase scheme and host, no default port, no
 * trailing slash. Two addresses that reach the same server compare equal.
 */
export function normalizeServerURL(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url.replace(/\/+$/, '');
  }
  // URL lowercases the scheme and host and drops a default port.
  const path = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${path}`;
}
