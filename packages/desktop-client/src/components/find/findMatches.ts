/** Anything marked with this attribute is not page content. */
export const FIND_IGNORE_ATTRIBUTE = 'data-find-ignore';

/** The same length as `text`, so a position in one is a position in both. */
function fold(text: string) {
  return Array.from({ length: text.length }, (_, index) => {
    const char = text[index];
    if (char === '−') return '-'; // the app's minus sign
    if (/\s/.test(char)) return ' ';
    const base = char.normalize('NFD')[0].toLowerCase();
    return base.length === 1 ? base : char;
  }).join('');
}

function isShown(element: Element) {
  return (
    !element.closest(`[${FIND_IGNORE_ATTRIBUTE}], script, style`) &&
    // Missing in the test environment
    (element.checkVisibility?.({ visibilityProperty: true }) ?? true)
  );
}

/** Text is read as one line within the closest element that is not inline. */
function getBlock(element: Element, root: Element) {
  let block: Element = element;
  while (
    block !== root &&
    block.parentElement &&
    getComputedStyle(block).display === 'inline'
  ) {
    block = block.parentElement;
  }
  return block;
}

type Line = { block: Element; text: string; nodes: Text[]; starts: number[] };

function getLines(root: Element): Line[] {
  const lines: Line[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!(node instanceof Text) || !node.data || !node.parentElement) continue;
    if (!isShown(node.parentElement)) continue;
    const block = getBlock(node.parentElement, root);
    let line = lines.at(-1);
    if (line?.block !== block) {
      line = { block, text: '', nodes: [], starts: [] };
      lines.push(line);
    }
    line.nodes.push(node);
    line.starts.push(line.text.length);
    line.text += fold(node.data);
  }
  return lines;
}

/** Where `typed` is on screen under `root`, in reading order. */
export function findMatches(root: Element, typed: string): Range[] {
  const query = fold(typed.trim());
  if (!query) return [];

  const matches: Range[] = [];
  for (const { text, nodes, starts } of getLines(root)) {
    // The text node that holds a position in the line
    const place = (position: number) => {
      const index = starts.filter(start => start <= position).length - 1;
      return { node: nodes[index], offset: position - starts[index] };
    };
    let at = text.indexOf(query);
    while (at !== -1) {
      const start = place(at);
      const last = place(at + query.length - 1);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(last.node, last.offset + 1);
      matches.push(range);
      at = text.indexOf(query, at + query.length);
    }
  }
  return matches;
}
