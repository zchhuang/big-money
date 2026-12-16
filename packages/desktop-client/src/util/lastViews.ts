const lastViews = new Map<string, string>();

/** Notes which view of a page is open. `path` is the page's own address. */
export function rememberView(path: string, view: string) {
  lastViews.set(path, view);
}

/**
 * Where a link to a page goes: the view last open there since the app
 * loaded. From within the page it goes to the page's first view.
 */
export function lastViewOf(path: string, isCurrent = false) {
  return isCurrent ? path : (lastViews.get(path) ?? path);
}
