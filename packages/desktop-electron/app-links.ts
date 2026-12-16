const APP_LINK_SCHEME = 'bigmoney:';
const MAX_LINK_LENGTH = 2000;

/**
 * Holds a `bigmoney://` link until the app can open it. A link can start the
 * app, and the page that follows links exists only once a budget is open. A
 * later link replaces one that nobody took.
 */
export function createAppLinkStore() {
  let pending: string | null = null;

  return {
    /** Keeps the link; false when it is not one of ours. */
    receive(link: string): boolean {
      if (
        link.length > MAX_LINK_LENGTH ||
        !link.toLowerCase().startsWith(APP_LINK_SCHEME)
      ) {
        return false;
      }
      pending = link;
      return true;
    },
    take(): string | null {
      const link = pending;
      pending = null;
      return link;
    },
  };
}
