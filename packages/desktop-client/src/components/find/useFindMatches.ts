import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

import { clearFindHighlights, showFindHighlights } from './findHighlights';
import { findMatches } from './findMatches';

const SEARCH_AGAIN_AFTER_MS = 150;

function scrollTo(match: Range | undefined) {
  match?.startContainer.parentElement?.scrollIntoView({
    block: 'center',
    inline: 'nearest',
  });
}

/** The matches of `typed` on the page, kept current while the page changes. */
export function useFindMatches(
  contentRef: RefObject<HTMLElement | null>,
  typed: string,
) {
  const [matches, setMatches] = useState<Range[]>([]);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;

    const first = findMatches(root, typed);
    setMatches(first);
    setCurrent(0);
    scrollTo(first[0]);

    // Figures load, months change, a link opens another page.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(
        () => setMatches(findMatches(root, typed)),
        SEARCH_AGAIN_AFTER_MS,
      );
    });
    observer.observe(root, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [contentRef, typed]);

  // Fewer matches than before: stay on the last one.
  const index = Math.min(current, Math.max(matches.length - 1, 0));

  useEffect(() => showFindHighlights(matches, index), [matches, index]);
  useEffect(() => clearFindHighlights, []);

  const step = (by: 1 | -1) => {
    if (matches.length === 0) return;
    const next = (index + by + matches.length) % matches.length;
    setCurrent(next);
    scrollTo(matches[next]);
  };

  return { count: matches.length, index, step };
}
