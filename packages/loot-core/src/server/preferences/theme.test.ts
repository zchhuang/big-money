import { describe, expect, it } from 'vitest';

import { normalizeStoredTheme } from './theme';

describe('normalizeStoredTheme', () => {
  it('keeps Late when it was chosen', () => {
    expect(normalizeStoredTheme('midnight')).toBe('midnight');
  });

  it.each(['dark', 'light', 'auto', 'unknown', '', null, undefined])(
    'loads %s as Normal',
    stored => {
      expect(normalizeStoredTheme(stored)).toBe('dark');
    },
  );
});
