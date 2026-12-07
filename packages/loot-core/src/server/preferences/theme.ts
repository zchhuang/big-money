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

/**
 * The custom theme to apply, as the installed-theme JSON. Night Shift has one
 * custom-theme slot (`installedCustomLightTheme`). Actual's system-appearance
 * mode ('auto') also had a dark slot; a theme installed there was the one a
 * dark screen showed, so under a stored 'auto' it wins (Night Shift is dark),
 * and the light slot is used only when the dark one is empty. Nothing is
 * written back: the stored slots stay until the user picks a theme.
 */
export function activeCustomTheme(
  storedTheme: string | null | undefined,
  lightSlot: string | null | undefined,
  darkSlot: string | null | undefined,
): string | undefined {
  if (storedTheme === 'auto' && darkSlot) return darkSlot;
  return lightSlot || undefined;
}
