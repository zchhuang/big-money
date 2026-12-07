import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as StyleModule from '#style';

import { ThemeSettings } from './Themes';

const mockSwitchTheme = vi.fn();
const mockSwitchDarkTheme = vi.fn();
const mockSetLight = vi.fn();
const mockSetDark = vi.fn();
const mockSetOverride = vi.fn();

let mockTheme: string = 'light';
let mockInstalledLight: string | undefined = undefined;
let mockInstalledDark: string | undefined = undefined;
let mockCustomCssOverride: string | undefined = undefined;

vi.mock('#hooks/useGlobalPref', () => ({
  useGlobalPref: (key: string) => {
    switch (key) {
      case 'installedCustomLightTheme':
        return [mockInstalledLight, mockSetLight];
      case 'installedCustomDarkTheme':
        return [mockInstalledDark, mockSetDark];
      case 'customCssOverride':
        return [mockCustomCssOverride, mockSetOverride];
      default:
        return [undefined, vi.fn()];
    }
  },
}));

vi.mock('#style', async () => {
  const actual = await vi.importActual<typeof StyleModule>('#style');
  return {
    ...actual,
    useTheme: () => [mockTheme, mockSwitchTheme],
    usePreferredDarkTheme: () => ['dark', mockSwitchDarkTheme],
  };
});

let mockCatalog: Array<{
  name: string;
  repo: string;
  mode: 'dark' | 'light';
}> = [];

vi.mock('#hooks/useThemeCatalog', () => ({
  useThemeCatalog: () => ({ data: mockCatalog, isLoading: false, error: null }),
}));

describe('ThemeSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTheme = 'dark';
    mockInstalledLight = undefined;
    mockInstalledDark = undefined;
    mockCustomCssOverride = undefined;
    mockCatalog = [];
  });

  describe('installing a custom theme', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('clears a dark-slot theme left by a system-appearance setup', async () => {
      const user = userEvent.setup();
      mockInstalledDark = JSON.stringify({
        id: 'old-dark',
        name: 'Old Dark',
        repo: 'someone/old-dark',
        cssContent: ':root { --color-pageText: #eeeeee; }',
      });
      mockCatalog = [
        { name: 'Ocean', repo: 'someone/ocean-theme', mode: 'dark' },
      ];
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(':root { --color-pageText: #ffffff; }', {
              status: 200,
            }),
        ),
      );
      render(<ThemeSettings />);

      await user.click(screen.getByRole('button', { name: 'Normal' }));
      await user.click(
        await screen.findByRole('button', { name: 'Custom theme' }),
      );
      await user.click(await screen.findByRole('button', { name: 'Ocean' }));

      await vi.waitFor(() => expect(mockSetLight).toHaveBeenCalled());
      expect(JSON.parse(mockSetLight.mock.calls.at(-1)?.[0])).toMatchObject({
        name: 'Ocean',
        repo: 'https://github.com/someone/ocean-theme',
      });
      expect(mockSetDark).toHaveBeenCalledWith('null');
    });
  });

  describe('custom CSS override indicator', () => {
    it('is hidden when customCssOverride is undefined', () => {
      render(<ThemeSettings />);
      expect(
        screen.queryByLabelText('Custom CSS override active — click to edit'),
      ).toBeNull();
    });

    it('is hidden when customCssOverride is an empty string', () => {
      mockCustomCssOverride = '';
      render(<ThemeSettings />);
      expect(
        screen.queryByLabelText('Custom CSS override active — click to edit'),
      ).toBeNull();
    });

    it('is hidden when customCssOverride is only whitespace', () => {
      mockCustomCssOverride = '   \n  ';
      render(<ThemeSettings />);
      expect(
        screen.queryByLabelText('Custom CSS override active — click to edit'),
      ).toBeNull();
    });

    it('is visible when customCssOverride has non-whitespace content', () => {
      mockCustomCssOverride = ':root { --color-accent: #ff00aa; }';
      render(<ThemeSettings />);
      expect(
        screen.getByLabelText('Custom CSS override active — click to edit'),
      ).toBeVisible();
    });

    it('opens the installer when clicked', async () => {
      const user = userEvent.setup();
      mockCustomCssOverride = ':root { --color-accent: #ff00aa; }';
      render(<ThemeSettings />);
      await user.click(
        screen.getByLabelText('Custom CSS override active — click to edit'),
      );
      // Installer heading appears on open
      expect(screen.getByText('Install Custom Theme')).toBeVisible();
    });
  });

  describe('built-in theme selection preserves override', () => {
    it('does not call setCustomCssOverride when switching to a built-in theme', async () => {
      const user = userEvent.setup();
      mockCustomCssOverride = ':root { --color-accent: #ff00aa; }';
      render(<ThemeSettings />);

      // The Select trigger is the only "Normal" button before the dropdown
      // is opened. Click it to reveal the menu.
      const select = screen.getByRole('button', { name: 'Normal' });
      await user.click(select);
      // The Select component renders menu items as buttons (not options).
      // After opening, "Late" appears as a button in the popover.
      const darkOption = await screen.findByRole('button', { name: 'Late' });
      await user.click(darkOption);

      expect(mockSetOverride).not.toHaveBeenCalled();
      expect(mockSwitchTheme).toHaveBeenCalledWith('midnight');
    });
  });
});
