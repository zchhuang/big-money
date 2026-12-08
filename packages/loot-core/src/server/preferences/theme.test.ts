import { describe, expect, it } from 'vitest';

import { migrateStoredTheme, normalizeStoredTheme } from './theme';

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

describe('migrateStoredTheme', () => {
  const lightSlot = '{"id":"light-one"}';
  const darkSlot = '{"id":"dark-one"}';

  it.each(['null', '[]', '"text"', 'not json'])(
    'treats a %s dark slot as empty rather than swapping it into use',
    dark => {
      expect(
        migrateStoredTheme({ theme: 'auto', light: lightSlot, dark }),
      ).toEqual({
        theme: 'dark',
        light: lightSlot,
        dark: undefined,
        hasChanged: true,
      });
    },
  );

  it('moves the dark-slot theme of an old system-appearance setup into use', () => {
    expect(
      migrateStoredTheme({ theme: 'auto', light: null, dark: darkSlot }),
    ).toEqual({
      theme: 'dark',
      light: darkSlot,
      dark: undefined,
      hasChanged: true,
    });
  });

  it('swaps the slots under auto when both are set, losing neither', () => {
    expect(
      migrateStoredTheme({ theme: 'auto', light: lightSlot, dark: darkSlot }),
    ).toEqual({
      theme: 'dark',
      light: darkSlot,
      dark: lightSlot,
      hasChanged: true,
    });
  });

  it('only normalizes the theme under auto when the dark slot is empty', () => {
    expect(
      migrateStoredTheme({ theme: 'auto', light: lightSlot, dark: '' }),
    ).toEqual({
      theme: 'dark',
      light: lightSlot,
      dark: undefined,
      hasChanged: true,
    });
  });

  it.each(['dark', 'midnight'])('changes nothing for %s', theme => {
    expect(
      migrateStoredTheme({ theme, light: lightSlot, dark: darkSlot }),
    ).toEqual({ theme, light: lightSlot, dark: darkSlot, hasChanged: false });
  });

  it('changes nothing when no theme was ever stored', () => {
    expect(
      migrateStoredTheme({ theme: undefined, light: null, dark: null }),
    ).toEqual({
      theme: 'dark',
      light: undefined,
      dark: undefined,
      hasChanged: false,
    });
  });

  it('stores Normal for a retired light theme without touching the slots', () => {
    expect(
      migrateStoredTheme({ theme: 'light', light: lightSlot, dark: darkSlot }),
    ).toEqual({
      theme: 'dark',
      light: lightSlot,
      dark: darkSlot,
      hasChanged: true,
    });
  });
});
