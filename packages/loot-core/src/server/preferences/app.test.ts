import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as asyncStorage from '#platform/server/asyncStorage';
// Imported from the server entry rather than ./app: preferences/app.ts and
// main.ts import each other, so main has to load first.
import { handlers } from '#server/main';

// The shared setup auto-mocks asyncStorage; use its in-memory store instead.
// (vi.mock is hoisted above the imports.)
vi.mock('#platform/server/asyncStorage', () =>
  vi.importActual('../../platform/server/asyncStorage/__mocks__/index'),
);

const lightSlot = JSON.stringify({
  id: 'light-one',
  name: 'Light One',
  repo: 'someone/light-one',
  cssContent: ':root { --color-pageText: #111111; }',
});
const darkSlot = JSON.stringify({
  id: 'dark-one',
  name: 'Dark One',
  repo: 'someone/dark-one',
  cssContent: ':root { --color-pageText: #eeeeee; }',
});

describe('load-global-prefs', () => {
  beforeEach(async () => {
    await asyncStorage.multiRemove([
      'theme',
      'installed-custom-theme',
      'installed-custom-dark-theme',
    ]);
    // Skips the platform lookup of a default folder, which tests lack.
    await asyncStorage.setItem('document-dir', '/budgets');
  });

  it('moves an old system-appearance setup to Normal with its dark theme in use', async () => {
    await asyncStorage.multiSet([
      ['theme', 'auto'],
      ['installed-custom-theme', lightSlot],
      ['installed-custom-dark-theme', darkSlot],
    ]);

    const prefs = await handlers['load-global-prefs']();

    expect(prefs.theme).toBe('dark');
    expect(prefs.installedCustomLightTheme).toBe(darkSlot);
    expect(prefs.installedCustomDarkTheme).toBe(lightSlot);
    // Written back, so later readers see the same state.
    expect(await asyncStorage.getItem('theme')).toBe('dark');
    expect(await asyncStorage.getItem('installed-custom-theme')).toBe(darkSlot);
    expect(await asyncStorage.getItem('installed-custom-dark-theme')).toBe(
      lightSlot,
    );
    // A second load changes nothing more.
    const again = await handlers['load-global-prefs']();
    expect(again.installedCustomLightTheme).toBe(darkSlot);
  });

  it('empties a slot that the move leaves empty', async () => {
    await asyncStorage.multiSet([
      ['theme', 'auto'],
      ['installed-custom-dark-theme', darkSlot],
    ]);

    const prefs = await handlers['load-global-prefs']();

    expect(prefs.installedCustomLightTheme).toBe(darkSlot);
    expect(prefs.installedCustomDarkTheme).toBeUndefined();
    expect(await asyncStorage.getItem('installed-custom-dark-theme')).toBe('');
    const again = await handlers['load-global-prefs']();
    expect(again.installedCustomDarkTheme).toBeUndefined();
  });

  it("keeps the light theme when upstream cleared the dark slot with 'null'", async () => {
    await asyncStorage.multiSet([
      ['theme', 'auto'],
      ['installed-custom-theme', lightSlot],
      ['installed-custom-dark-theme', 'null'],
    ]);

    const prefs = await handlers['load-global-prefs']();

    expect({
      theme: prefs.theme,
      light: prefs.installedCustomLightTheme,
      dark: prefs.installedCustomDarkTheme,
    }).toEqual({ theme: 'dark', light: lightSlot, dark: undefined });
  });

  it('still loads the migrated prefs when saving them fails', async () => {
    await asyncStorage.multiSet([
      ['theme', 'auto'],
      ['installed-custom-theme', lightSlot],
      ['installed-custom-dark-theme', darkSlot],
    ]);
    const multiSet = vi
      .spyOn(asyncStorage, 'multiSet')
      .mockRejectedValueOnce(new Error('disk full'));

    const prefs = await handlers['load-global-prefs']();
    multiSet.mockRestore();

    expect({
      theme: prefs.theme,
      light: prefs.installedCustomLightTheme,
    }).toEqual({ theme: 'dark', light: darkSlot });
    // When the write fails before anything is stored, the next load
    // migrates again.
    expect(await asyncStorage.getItem('theme')).toBe('auto');
  });

  it('leaves Late and its custom theme alone', async () => {
    await asyncStorage.multiSet([
      ['theme', 'midnight'],
      ['installed-custom-theme', lightSlot],
      ['installed-custom-dark-theme', darkSlot],
    ]);

    const prefs = await handlers['load-global-prefs']();

    expect(prefs.theme).toBe('midnight');
    expect(prefs.installedCustomLightTheme).toBe(lightSlot);
    expect(await asyncStorage.getItem('installed-custom-dark-theme')).toBe(
      darkSlot,
    );
  });
});
