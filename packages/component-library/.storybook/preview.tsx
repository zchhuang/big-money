import { type ReactNode } from 'react';

import type { Preview } from '@storybook/react-vite';

import darkThemeCss from '../src/themes/dark.css?inline';
import midnightThemeCss from '../src/themes/midnight.css?inline';
import paletteCss from '../src/themes/palette.css?inline';

// Night Shift's two modes: Normal (dark) and Late (midnight).
const THEMES = {
  dark: darkThemeCss,
  midnight: midnightThemeCss,
} as const;

function isThemeName(value: unknown): value is keyof typeof THEMES {
  return typeof value === 'string' && Object.hasOwn(THEMES, value);
}

const ThemedStory = ({
  themeName,
  children,
}: {
  themeName?: unknown;
  children?: ReactNode;
}) => {
  // A stale URL or saved global (e.g. Actual's old `theme:light`) falls back
  // to Normal rather than breaking every story.
  const themeCss = isThemeName(themeName) ? THEMES[themeName] : THEMES.dark;

  return (
    <div>
      <style>{paletteCss}</style>
      <style>{themeCss}</style>
      {children}
    </div>
  );
};

const preview: Preview = {
  decorators: [
    (Story, { globals }) => {
      const themeName = globals.theme;

      return (
        <ThemedStory themeName={themeName}>
          <Story />
        </ThemedStory>
      );
    },
  ],
  globalTypes: {
    theme: {
      name: 'Theme',
      description: 'Global theme for components',
      defaultValue: 'dark',
      toolbar: {
        icon: 'circlehollow',
        items: [
          { value: 'dark', title: 'Normal' },
          { value: 'midnight', title: 'Late' },
        ],
      },
    },
  },
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },

    a11y: {
      // 'todo' - show a11y violations in the test UI only
      // 'error' - fail CI on a11y violations
      // 'off' - skip a11y checks entirely
      test: 'todo',
    },
  },
};

export default preview;
