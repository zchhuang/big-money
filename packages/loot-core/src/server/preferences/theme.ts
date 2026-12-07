import type { DarkTheme } from '#types/prefs';

/**
 * Night Shift has two modes: Normal ('dark') and Late ('midnight'). Late is
 * only ever chosen in Settings, so a stored 'light' or 'auto' (from upstream
 * Actual or an earlier build) loads as Normal. This is the one place stored
 * themes are normalized.
 */
export function normalizeStoredTheme(
  stored: string | null | undefined,
): DarkTheme {
  return stored === 'midnight' ? 'midnight' : 'dark';
}
