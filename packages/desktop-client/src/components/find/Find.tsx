import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { isElectron } from '@actual-app/core/shared/environment';

import { PAGE_SEARCH_ATTRIBUTE } from '#components/common/Search';

import { FindBar } from './FindBar';

type FindProps = { contentRef: RefObject<HTMLElement | null> };

function findSearchField(): HTMLInputElement | null {
  // A dialog covers the page, so only its own field counts.
  const dialog = [...document.querySelectorAll('[role="dialog"]')].at(-1);
  const fields = (dialog ?? document).querySelectorAll<HTMLInputElement>(
    `input[${PAGE_SEARCH_ATTRIBUTE}]`,
  );
  return (
    [...fields].find(
      // Missing in the test environment
      field => field.checkVisibility?.({ visibilityProperty: true }) ?? true,
    ) ?? null
  );
}

/**
 * ⌘F. A page with a search field of its own uses that: long lists only draw
 * the rows in view, so finding text on screen would miss the rest. Elsewhere,
 * and on a second press, it finds text on the page: with the find bar in the
 * desktop app, which has no other, and with the browser's own find on the web.
 */
export function Find({ contentRef }: FindProps) {
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusTo = useRef<Element | null>(null);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (
      e.key.toLowerCase() !== 'f' ||
      !(e.metaKey || e.ctrlKey) ||
      e.shiftKey ||
      e.altKey ||
      e.defaultPrevented
    ) {
      return;
    }

    if (isOpen) {
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }
    const field = findSearchField();
    if (field && field !== document.activeElement) {
      e.preventDefault();
      field.focus();
      field.select();
      return;
    }
    if (!isElectron()) return;
    e.preventDefault();
    if (document.querySelector('[role="dialog"]')) return;
    returnFocusTo.current = document.activeElement;
    setIsOpen(true);
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  if (!isOpen) return null;
  return (
    <FindBar
      inputRef={inputRef}
      contentRef={contentRef}
      onClose={() => {
        setIsOpen(false);
        if (returnFocusTo.current instanceof HTMLElement) {
          returnFocusTo.current.focus({ preventScroll: true });
        }
      }}
    />
  );
}
