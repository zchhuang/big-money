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
  const [colors, setColors] = useState<Record<string, string>>({});

  useLayoutEffect(() => {
    // The theme key changes after the new variables are committed, so this
    // reads them as soon as a mode or custom theme changes. A system
    // light/dark switch changes which stylesheet applies without new CSS.
    const update = () => setColors(readThemeColors());
    update();
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    systemTheme.addEventListener('change', update);
    return () => systemTheme.removeEventListener('change', update);
  }, [themeKey]);

  return colors;
}
