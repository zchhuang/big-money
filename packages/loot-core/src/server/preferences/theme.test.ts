import { describe, expect, it } from 'vitest';

import { activeCustomTheme, normalizeStoredTheme } from './theme';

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

describe('activeCustomTheme', () => {
  const lightSlot = '{"id":"light-one"}';
  const darkSlot = '{"id":"dark-one"}';

  it('keeps the dark-slot theme of an old system-appearance setup', () => {
    expect(activeCustomTheme('auto', null, darkSlot)).toBe(darkSlot);
  });

  it('prefers the dark slot under auto when both slots are set', () => {
    expect(activeCustomTheme('auto', lightSlot, darkSlot)).toBe(darkSlot);
  });

  it('uses the light slot under auto when the dark slot is empty', () => {
    expect(activeCustomTheme('auto', lightSlot, '')).toBe(lightSlot);
  });

  it.each(['dark', 'midnight', 'light', null])(
    'ignores the dark slot outside auto (%s)',
    stored => {
      expect(activeCustomTheme(stored, lightSlot, darkSlot)).toBe(lightSlot);
      expect(activeCustomTheme(stored, null, darkSlot)).toBeUndefined();
    },
  );
});
