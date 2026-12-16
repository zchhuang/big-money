import { useLayoutEffect, useRef, useState } from 'react';

/**
 * How many of a row's children fit in it, from the first. The row clips the
 * rest, and this is measured again whenever the row or a child changes size.
 */
export function useFittingTabs(tabCount: number) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [fittingCount, setFittingCount] = useState(tabCount);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const tabs = [...row.children];

    function measure() {
      if (!row) return;
      // Widths on screen can be fractions of a pixel apart.
      const end = row.getBoundingClientRect().right + 1;
      const firstClipped = tabs.findIndex(
        tab => tab.getBoundingClientRect().right > end,
      );
      setFittingCount(firstClipped === -1 ? tabs.length : firstClipped);
    }

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    for (const tab of tabs) observer.observe(tab);
    return () => observer.disconnect();
  }, [tabCount]);

  return { rowRef, fittingCount };
}
