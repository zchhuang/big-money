import { useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

import { moveTo } from './savedOrder';

/** On the element around everything that can change places. */
export const REORDER_ROOT = { 'data-reorder-root': '' };

/** On each thing that can. */
export function reorderItem(id: string) {
  return { 'data-reorder-id': id };
}

const SCROLL_EDGE = 48;
const SCROLL_STEP = 10;

function scrollerOf(element: Element): Element | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
  }
  return null;
}

export type DropLinePlace = { top: number; left: number; width: number };
export type GripProps = {
  isDragging: boolean;
  /** Its place in its list, from 1. */
  position: number;
  count: number;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

/**
 * Puts things in another order by dragging a grip, with a mouse or a finger,
 * or with the arrow keys on it. Rows stay plain table rows and list items:
 * react-aria's own drag and drop needs its grid and list roles.
 *
 * Each of `lists` is ordered apart: nothing moves from one to another. The
 * new order of the list goes to `onReorder`.
 */
export function useReorder(
  lists: ReadonlyArray<readonly string[]>,
  onReorder: (ids: string[]) => void,
) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [line, setLine] = useState<DropLinePlace | null>(null);

  function startDrag(
    event: PointerEvent<HTMLElement>,
    id: string,
    ids: readonly string[],
  ) {
    const grip = event.currentTarget;
    const root = grip.closest('[data-reorder-root]');
    if (event.button !== 0 || !root) return;
    const { pointerId } = event;
    const scroller = scrollerOf(root);
    const startY = event.clientY;
    let y = startY;
    let index: number | null = null;
    let frame = 0;
    const session = new AbortController();
    const { signal } = session;
    // Keeps the cursor and the hover on the grip while the pointer is away.
    grip.setPointerCapture?.(pointerId);

    function place() {
      const boxes = new Map(
        [...(root?.querySelectorAll('[data-reorder-id]') ?? [])].map(item => [
          item.getAttribute('data-reorder-id'),
          item.getBoundingClientRect(),
        ]),
      );
      const known = ids.flatMap(entry => boxes.get(entry) ?? []);
      if (known.length !== ids.length) return;
      const passed = known.filter(box => box.top + box.height / 2 < y).length;
      index = passed;
      const from = ids.indexOf(id);
      const isSamePlace = passed === from || passed === from + 1;
      const box = known[Math.min(passed, known.length - 1)];
      setLine(
        isSamePlace
          ? null
          : {
              top: passed < known.length ? box.top : box.bottom,
              left: box.left,
              width: box.width,
            },
      );
    }
    function scroll() {
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        const step =
          y < box.top + SCROLL_EDGE
            ? -SCROLL_STEP
            : y > box.bottom - SCROLL_EDGE
              ? SCROLL_STEP
              : 0;
        const before = scroller.scrollTop;
        if (step !== 0) scroller.scrollTop += step;
        if (scroller.scrollTop !== before) place();
      }
      frame = requestAnimationFrame(scroll);
    }
    function end() {
      session.abort();
      cancelAnimationFrame(frame);
      setDraggedId(null);
      setLine(null);
    }

    const isOurs = (other: globalThis.PointerEvent) =>
      other.pointerId === pointerId;
    window.addEventListener(
      'pointermove',
      moved => {
        if (!isOurs(moved)) return;
        y = moved.clientY;
        if (index === null) {
          // A press that hardly moves is not a drag.
          if (Math.abs(y - startY) < 4) return;
          setDraggedId(id);
          frame = requestAnimationFrame(scroll);
        }
        place();
      },
      { signal },
    );
    window.addEventListener(
      'pointerup',
      up => {
        if (!isOurs(up)) return;
        const next = index === null ? ids : moveTo(ids, id, index);
        end();
        if (next.some((entry, at) => entry !== ids[at])) onReorder([...next]);
      },
      { signal },
    );
    window.addEventListener(
      'pointercancel',
      cancelled => {
        if (isOurs(cancelled)) end();
      },
      { signal },
    );
    window.addEventListener(
      'keydown',
      key => {
        if (key.key !== 'Escape') return;
        key.stopPropagation();
        end();
      },
      { signal, capture: true },
    );
  }

  function gripFor(id: string): GripProps {
    const ids = lists.find(list => list.includes(id)) ?? [];
    const at = ids.indexOf(id);
    return {
      isDragging: draggedId === id,
      position: at + 1,
      count: ids.length,
      onPointerDown: event => startDrag(event, id, ids),
      onKeyDown: event => {
        const step =
          event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
        if (step === 0) return;
        // The page would scroll, or a tree move its focus.
        event.preventDefault();
        event.stopPropagation();
        const to = at + step;
        if (to < 0 || to >= ids.length) return;
        onReorder(moveTo(ids, id, step === 1 ? to + 1 : to));
      },
    };
  }

  return { draggedId, line, gripFor };
}
