// What the server tells the desktop app that started it, while it starts
// (`process.parentPort`). The desktop app mirrors these names in
// packages/desktop-electron/sync-server-wait.ts; a test keeps them equal.

/** Backing up before an upgrade's migrations; the desktop app waits. */
export const SERVER_BACKING_UP = 'server-backing-up';
export const SERVER_BACKED_UP = 'server-backed-up';
/** The backup advanced: `{ type, bytes }`, at most every 10 seconds. */
export const SERVER_BACKUP_PROGRESS = 'server-backup-progress';

/**
 * Tells the desktop app, when it started this server, what the server is
 * doing. Elsewhere there is no parent port, and this does nothing.
 */
export function tellDesktopApp(type: string, detail: { bytes?: number } = {}) {
  const port: unknown = Reflect.get(process, 'parentPort');
  if (
    typeof port === 'object' &&
    port !== null &&
    'postMessage' in port &&
    typeof port.postMessage === 'function'
  ) {
    port.postMessage({ type, ...detail });
  }
}
