import { describe, expect, it } from 'vitest';

import { themeOptions, toShownTheme } from './theme';

describe('toShownTheme', () => {
  it('keeps every theme that can be chosen', () => {
    for (const [theme] of themeOptions) {
      expect(toShownTheme(theme)).toBe(theme);
    }
  });

  it('shows Normal for a retired, unknown or missing theme', () => {
    for (const stored of ['auto', 'light', 'nonsense', undefined]) {
      expect(toShownTheme(stored)).toBe('dark');
    }
  });
});
