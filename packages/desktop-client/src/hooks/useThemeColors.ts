import { useLayoutEffect, useState } from 'react';

import { theme } from '@actual-app/components/theme';

import { useThemeKey } from '#style/themeKey';

const VAR_STRING_REGEX = /^var\((--.*)\)$/;

function readThemeColors(): Record<string, string> {
  const computedStyle = window.getComputedStyle(document.documentElement);
  return Object.fromEntries(
    Object.entries(theme).map(([key, value]) => {
      const match = value.match(VAR_STRING_REGEX);
      return [
        key,
        match ? computedStyle.getPropertyValue(match[1]).trim() : value,
      ];
    }),
  );
}

export function useThemeColors(): Record<string, string> {
  // Changes whenever ThemeStyle or CustomThemeStyle render different CSS.
  const themeKey = useThemeKey();
  const [colors, setColors] = useState(readThemeColors);

  useLayoutEffect(() => {
    // The theme key changes after the new variables are committed, so this
    // reads them as soon as the mode or a custom theme changes. Night Shift
    // has no light palette, so the system colour scheme changes nothing.
    setColors(readThemeColors());
  }, [themeKey]);

  return colors;
}
