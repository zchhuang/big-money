import { useEffect } from 'react';

import { useThemeKey } from '#style/themeKey';

const VAR_STRING_REGEX = /^var\((--.*)\)$/;

/**
 * Sets the theme-color meta tag (for browsers that use it) and document.body
 * background-color (for Safari 26+, which derives status bar tint from body).
 * Re-runs whenever the rendered theme CSS changes (built-in theme, custom
 * theme, CSS override), so the status bar follows the app theme.
 */
export function useMetaThemeColor(color?: string) {
  const themeKey = useThemeKey();

  useEffect(() => {
    if (!color) return;

    const resolved = getPropertyValueFromVarString(color);
    // An unresolved variable means the theme CSS is not rendered yet; the
    // effect runs again once it is published.
    if (!resolved) return;

    setThemeColorMetaContent(resolved);
    document.body.style.backgroundColor = resolved;
  }, [color, themeKey]);
}

function setThemeColorMetaContent(color: string) {
  const metaTags = document.getElementsByTagName('meta');
  const existing = [...metaTags].find(tag => tag.name === 'theme-color');
  if (existing) {
    existing.setAttribute('content', color);
    return;
  }
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.setAttribute('content', color);
  document.head.appendChild(meta);
}

function getPropertyValueFromVarString(varString: string) {
  const match = varString.match(VAR_STRING_REGEX);
  return match
    ? window
        .getComputedStyle(document.documentElement)
        .getPropertyValue(match[1])
        .trim()
    : varString;
}
