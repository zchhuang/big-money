import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { usePublishThemeLayer } from '#style/themeKey';

import { useThemeColors } from './useThemeColors';

function Theme({ css }: { css: string }) {
  usePublishThemeLayer('base', css);
  return <style>{css}</style>;
}

function PageText() {
  const colors = useThemeColors();
  return <span data-testid="page-text">{colors.pageText}</span>;
}

function App({ css }: { css: string }) {
  return (
    <>
      <Theme css={css} />
      <PageText />
    </>
  );
}

describe('useThemeColors', () => {
  beforeAll(() => {
    // jsdom has no matchMedia; the hook only listens to it.
    window.matchMedia ??= (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList;
  });

  it('re-reads the theme variables when the rendered theme CSS changes', () => {
    const { rerender } = render(
      <App css=":root { --color-pageText: #010101; }" />,
    );
    expect(screen.getByTestId('page-text').textContent).toBe('#010101');

    rerender(<App css=":root { --color-pageText: #020202; }" />);
    expect(screen.getByTestId('page-text').textContent).toBe('#020202');
  });
});
