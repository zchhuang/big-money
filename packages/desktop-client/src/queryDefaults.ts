import type { DefaultOptions } from '@tanstack/react-query';

/**
 * Reads and changes go to the backend on this device, which works without a
 * network and answers for the server when there is none. By default the
 * library would hold them all back while the browser is offline.
 */
export const queryDefaults = {
  queries: {
    networkMode: 'always',
    // Off by default in this mode; the server's answers are worth a new try.
    refetchOnReconnect: true,
  },
  mutations: { networkMode: 'always' },
} satisfies DefaultOptions;
