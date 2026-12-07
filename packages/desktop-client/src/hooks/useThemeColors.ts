import { useLayoutEffect, useState } from 'react';

import { theme } from '@actual-app/components/theme';

import { useGlobalPref } from '#hooks/useGlobalPref';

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
  const [activeTheme] = useGlobalPref('theme');
  const [preferredDarkTheme] = useGlobalPref('preferredDarkTheme');
  const [lightTheme] = useGlobalPref('installedCustomLightTheme');
  const [darkTheme] = useGlobalPref('installedCustomDarkTheme');
  const [customCss] = useGlobalPref('customCssOverride');
  const [colors, setColors] = useState<Record<string, string>>({});

  useLayoutEffect(() => {
    // ThemeStyle commits its variables in the same render. Read after that
    // commit so charts and formula widgets follow a mode change immediately.
    const update = () => setColors(readThemeColors());
    update();
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    systemTheme.addEventListener('change', update);
    return () => systemTheme.removeEventListener('change', update);
  }, [activeTheme, preferredDarkTheme, lightTheme, darkTheme, customCss]);

  return colors;
}
