import { useRef, useState } from 'react';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Search } from '#components/common/Search';

import { Find } from './Find';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

function useDesktopApp() {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Electron');
}

function PageSearch({ name }: { name: string }) {
  const [text, setText] = useState('');
  return <Search value={text} onChange={setText} placeholder={name} />;
}

function App({ hasSearch = false, hasDialog = false }) {
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <>
      <nav>Budget</nav>
      <Find contentRef={contentRef} />
      <div ref={contentRef}>
        <p>Budget for January</p>
        <p>Your budget</p>
        {hasSearch && <PageSearch name="Page search" />}
      </div>
      {hasDialog && (
        <div role="dialog">
          <PageSearch name="Dialog search" />
        </div>
      )}
    </>
  );
}

const pressFind = (user: ReturnType<typeof userEvent.setup>) =>
  user.keyboard('{Meta>}f{/Meta}');
const bar = () => screen.queryByRole('search');
const status = () => screen.getByRole('status').textContent;

describe('Find', () => {
  it("goes to the page's own search, then finds on the page", async () => {
    useDesktopApp();
    const user = userEvent.setup();
    render(<App hasSearch />);
    await pressFind(user);
    expect(screen.getByPlaceholderText('Page search')).toHaveFocus();
    expect(bar()).not.toBeInTheDocument();

    await pressFind(user);
    expect(bar()).toBeInTheDocument();
  });

  it("goes to a dialog's search, not the one it covers", async () => {
    const user = userEvent.setup();
    render(<App hasSearch hasDialog />);
    await pressFind(user);
    expect(screen.getByPlaceholderText('Dialog search')).toHaveFocus();
  });

  it('steps through the matches on the page, without the navigation', async () => {
    useDesktopApp();
    const user = userEvent.setup();
    render(<App />);
    await pressFind(user);
    await user.keyboard('budget');
    expect(status()).toBe('1 of 2');
    await user.keyboard('{Enter}');
    expect(status()).toBe('2 of 2');
    await user.keyboard('{Enter}');
    expect(status()).toBe('1 of 2');
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(status()).toBe('2 of 2');

    await user.keyboard('x');
    expect(status()).toBe('No matches');
    await user.keyboard('{Escape}');
    expect(bar()).not.toBeInTheDocument();
  });

  it('leaves a web browser its own find where a page has no search', async () => {
    const user = userEvent.setup();
    const seen = vi.fn((e: KeyboardEvent) => e.defaultPrevented);
    window.addEventListener('keydown', seen);
    render(<App />);
    await pressFind(user);
    window.removeEventListener('keydown', seen);
    expect(bar()).not.toBeInTheDocument();
    expect(seen).toHaveLastReturnedWith(false);
  });
});
