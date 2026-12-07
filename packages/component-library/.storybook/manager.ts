import { addons } from 'storybook/manager-api';
import { create } from 'storybook/theming/create';

// Storybook's own chrome, in Night Shift's Normal mode. Storybook's manager
// theme takes literal colours, not CSS variables, so these mirror the
// DESIGN.md tokens; components themselves use the theme.* tokens.
const bullion = '#F2B84B';
const onBullion = '#1A1300';
const carbon = '#0E1014';
const graphite = '#161A20';
const graphiteLine = '#2A313B';
const chalk = '#ECEEF1';
const chalkDim = '#9AA3AF';

const theme = create({
  base: 'dark',
  brandTitle: 'Big Money components',

  // UI colors
  colorPrimary: bullion,
  colorSecondary: bullion,

  // App chrome
  appBg: carbon,
  appContentBg: graphite,
  appPreviewBg: carbon,
  appBorderColor: graphiteLine,
  appBorderRadius: 4,

  // Fonts
  fontBase:
    '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontCode: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',

  // Text colors
  textColor: chalk,
  textInverseColor: onBullion,
  textMutedColor: chalkDim,

  // Toolbar
  barTextColor: chalkDim,
  barHoverColor: bullion,
  barSelectedColor: bullion,
  barBg: graphite,

  // Form colors
  buttonBg: graphite,
  buttonBorder: graphiteLine,
  booleanBg: carbon,
  booleanSelectedBg: bullion,
  inputBg: carbon,
  inputBorder: graphiteLine,
  inputTextColor: chalk,
  inputBorderRadius: 4,
});

addons.setConfig({
  theme,
  enableShortcuts: true,
  isFullscreen: false,
  isToolshown: true,
  sidebar: {
    collapsedRoots: [],
    filters: {
      patterns: item => {
        // Hide stories that are marked as internal
        return !item.tags?.includes('internal');
      },
    },
  },
});
