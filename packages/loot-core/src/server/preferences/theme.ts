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

type StoredThemePrefs = {
  theme: string | null | undefined;
  /** `installed-custom-theme`: the one custom theme Night Shift applies. */
  light: string | null | undefined;
  /** `installed-custom-dark-theme`: used only by Actual's 'auto' mode. */
  dark: string | null | undefined;
};

/**
 * The one-time move of stored theme prefs to Night Shift, run when global
 * prefs load. The theme becomes Normal unless it is Late. Under Actual's
 * system-appearance mode ('auto') the theme installed for dark appearance was
 * the one a dark screen showed, and Night Shift is always dark, so it moves
 * into the applied slot; the other one moves to the dark slot rather than
 * being lost. `hasChanged` says the caller must write the result back, so
 * every later reader (the legacy-override migration, Settings) sees it.
 */
export function migrateStoredTheme(stored: StoredThemePrefs): {
  theme: DarkTheme;
  light: string | undefined;
  dark: string | undefined;
  hasChanged: boolean;
} {
  const theme = normalizeStoredTheme(stored.theme);
  const isSwapped = stored.theme === 'auto' && Boolean(stored.dark);
  return {
    theme,
    light: (isSwapped ? stored.dark : stored.light) || undefined,
    dark: (isSwapped ? stored.light : stored.dark) || undefined,
    hasChanged: (stored.theme != null && stored.theme !== theme) || isSwapped,
  };
}
