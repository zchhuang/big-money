import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Button } from './Button';
import { Tooltip } from './Tooltip';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Tooltip', () => {
  it.each([
    ['opening', () => undefined],
    ['closing', (target: HTMLElement) => fireEvent.mouseLeave(target)],
  ])('leaves no timer behind when removed while %s', (_case, act) => {
    const { container, unmount } = render(
      <Tooltip content="Help">
        <Button>Target</Button>
      </Tooltip>,
    );
    const target = container.firstElementChild;
    if (!(target instanceof HTMLElement)) throw new Error('No tooltip target');
    expect(screen.getByText('Target')).toBeTruthy();
    const before = vi.getTimerCount();
    fireEvent.mouseEnter(target);
    act(target);
    expect(vi.getTimerCount()).toBeGreaterThan(before);
    unmount();
    expect(vi.getTimerCount()).toBe(before);
  });
});
