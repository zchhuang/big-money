import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { usePublishThemeLayer } from '#style/themeKey';

import { useMetaThemeColor } from './useMetaThemeColor';

// The published layer store is module-global, so every render publishes CSS
// no earlier test has used.
let cssCounter = 0;
function nextCss() {
  cssCounter++;
  return `:root { --test-layer: ${cssCounter}; }`;
}

function renderThemeColor(color?: string) {
  return renderHook(
    ({ css }: { css: string }) => {
      usePublishThemeLayer('base', css);
      useMetaThemeColor(color);
    },
    { initialProps: { css: nextCss() } },
  );
}

function getThemeColorMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  return meta?.getAttribute('content') ?? null;
}

function setCssVar(name: string, value: string) {
  document.documentElement.style.setProperty(name, value);
}

beforeEach(() => {
  document.body.style.backgroundColor = '';
  document.querySelector('meta[name="theme-color"]')?.remove();
  document.documentElement.style.removeProperty('--color-mobileViewTheme');
});

describe('useMetaThemeColor', () => {
  describe('when color is undefined', () => {
    it('sets neither the theme-color meta tag nor the body background', () => {
      renderThemeColor(undefined);
      expect({
        meta: getThemeColorMeta(),
        background: document.body.style.backgroundColor,
      }).toEqual({ meta: null, background: '' });
    });
  });

  describe('when color is a literal hex value', () => {
    it('creates the meta tag and sets it and the body background', () => {
      renderThemeColor('#1a2b3c');
      // jsdom normalizes an assigned hex to rgb()
      expect({
        meta: getThemeColorMeta(),
        background: document.body.style.backgroundColor,
      }).toEqual({ meta: '#1a2b3c', background: 'rgb(26, 43, 60)' });
    });
  });

  describe('when color is a CSS var()', () => {
    it('resolves the var via getComputedStyle', () => {
      setCssVar('--color-mobileViewTheme', '  #fedcba  ');
      const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle');

      renderThemeColor('var(--color-mobileViewTheme)');

      expect(getComputedStyleSpy).toHaveBeenCalledWith(
        document.documentElement,
      );
      expect({
        meta: getThemeColorMeta(),
        background: document.body.style.backgroundColor,
      }).toEqual({ meta: '#fedcba', background: 'rgb(254, 220, 186)' });
    });

    it('leaves the meta tag and body alone while the var is unset', () => {
      renderThemeColor('var(--color-mobileViewTheme)');
      expect({
        meta: getThemeColorMeta(),
        background: document.body.style.backgroundColor,
      }).toEqual({ meta: null, background: '' });
    });
  });

  describe('theme reactivity', () => {
    it('re-reads the colour when the rendered theme CSS changes', () => {
      setCssVar('--color-mobileViewTheme', '#111');
      const { rerender } = renderThemeColor('var(--color-mobileViewTheme)');
      expect(document.body.style.backgroundColor).toBe('rgb(17, 17, 17)');

      setCssVar('--color-mobileViewTheme', '#222');
      rerender({ css: nextCss() });

      expect({
        meta: getThemeColorMeta(),
        background: document.body.style.backgroundColor,
      }).toEqual({ meta: '#222', background: 'rgb(34, 34, 34)' });
    });

    it('does not re-read the colour while the theme CSS is unchanged', () => {
      setCssVar('--color-mobileViewTheme', '#111');
      const { rerender } = renderThemeColor('var(--color-mobileViewTheme)');
      const css = nextCss();
      rerender({ css });

      setCssVar('--color-mobileViewTheme', '#222');
      rerender({ css });

      expect(document.body.style.backgroundColor).toBe('rgb(17, 17, 17)');
    });
  });
});
