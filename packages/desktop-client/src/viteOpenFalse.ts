import type { Plugin } from 'vite';

/**
 * Makes `vite --open false` keep the browser closed. Vite reads that `false`
 * as a path and opens `/false` in the person's own browser: on a web port with
 * no server behind it, an error that looks like it came from their real app.
 */
export function viteOpenFalse(): Plugin {
  return {
    name: 'vite-open-false',
    config(config) {
      if (config.server?.open === 'false') {
        return { server: { open: false } };
      }
    },
  };
}
