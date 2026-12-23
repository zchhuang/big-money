import path from 'node:path';

import type { CapacitorConfig } from '@capacitor/cli';

const actualAppWebBuildPath = path.join(
  path.dirname(require.resolve('@actual-app/web/package.json')),
  'build',
);

const baseConfig: CapacitorConfig = {
  appId: 'org.actualbudget',
  appName: 'Big Money',
  webDir: actualAppWebBuildPath,
};

const devConfig: CapacitorConfig = {
  ...baseConfig,
  server: {
    allowNavigation: ['localhost'],
  },
};

// NODE_ENV is unset in development, 'production' in production builds.
const config: CapacitorConfig =
  process.env.NODE_ENV === 'production' ? baseConfig : devConfig;

// https://capacitorjs.com/docs/config
// eslint-disable-next-line import/no-default-export
export default config;
