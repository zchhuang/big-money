import { useLayoutEffect, useSyncExternalStore } from 'react';

// The style components that write theme CSS variables publish the CSS they
// render here, so code that reads the variables back (charts, formula
// widgets) can re-read them whenever that CSS changes, without knowing which
// preferences produce it.

type ThemeLayer = 'base' | 'custom';

const layers: Record<ThemeLayer, string> = { base: '', custom: '' };
let version = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getVersion() {
  return version;
}

/** Publish the CSS a theme layer rendered, after it is committed. */
export function usePublishThemeLayer(layer: ThemeLayer, css: string) {
  useLayoutEffect(() => {
    if (layers[layer] === css) return;
    layers[layer] = css;
    version++;
    listeners.forEach(listener => listener());
  }, [layer, css]);
}

/** A number that changes whenever the rendered theme CSS changes. */
export function useThemeKey(): number {
  return useSyncExternalStore(subscribe, getVersion);
}
