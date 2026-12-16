import { theme } from '@actual-app/components/theme';
import { injectGlobal } from '@emotion/css';

const ALL = 'find-matches';
const CURRENT = 'find-current';

// Missing in the test environment
const isSupported = typeof CSS !== 'undefined' && 'highlights' in CSS;

/**
 * Colors matches without touching the page's own elements, so React never
 * sees a change. The match you are on is the selection, hence the signal color.
 */
export function showFindHighlights(matches: Range[], current: number) {
  if (!isSupported) return;
  CSS.highlights.set(ALL, new Highlight(...matches));
  const highlight = new Highlight(...matches.slice(current, current + 1));
  highlight.priority = 1;
  CSS.highlights.set(CURRENT, highlight);
}

export function clearFindHighlights() {
  if (!isSupported) return;
  CSS.highlights.delete(ALL);
  CSS.highlights.delete(CURRENT);
}

// oxlint-disable-next-line typescript/no-unused-expressions -- adds the rules once
injectGlobal`
  ::highlight(${ALL}) {
    background-color: ${theme.tableBorder};
    color: ${theme.pageText};
  }
  ::highlight(${CURRENT}) {
    background-color: ${theme.buttonPrimaryBackground};
    color: ${theme.buttonPrimaryText};
  }
`;
