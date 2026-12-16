import { getNormalisedString } from '@actual-app/core/shared/normalisation';

export type Searchable = {
  name: string;
  /** Other words for the same thing, such as "net worth" for Wealth. */
  keywords?: readonly string[];
};

export type SearchMatch<T> = {
  item: T;
  /** Lower is better. */
  score: number;
  /** The other word that was matched, when the name itself was not. */
  keyword: string | null;
};

const NAME_IS = 0;
const NAME_STARTS = 1;
const KEYWORD_IS = 2;
const NAME_WORD_STARTS = 3;
const KEYWORD_STARTS = 4;
const NAME_CONTAINS = 5;
const ALL_WORDS_FOUND = 6;

function normalise(text: string) {
  return getNormalisedString(text).trim().replace(/\s+/g, ' ');
}

function startsAWord(text: string, query: string) {
  return (
    text.startsWith(query) ||
    text.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(query)) ||
    text.includes(` ${query}`)
  );
}

function matchItem<T extends Searchable>(
  item: T,
  query: string,
): SearchMatch<T> | null {
  const name = normalise(item.name);
  if (name === query) return { item, score: NAME_IS, keyword: null };
  if (name.startsWith(query)) {
    return { item, score: NAME_STARTS, keyword: null };
  }

  const keywords = (item.keywords ?? []).map(text => ({
    text,
    normalised: normalise(text),
  }));
  const same = keywords.find(({ normalised }) => normalised === query);
  if (same) return { item, score: KEYWORD_IS, keyword: same.text };
  if (startsAWord(name, query)) {
    return { item, score: NAME_WORD_STARTS, keyword: null };
  }
  const started = keywords.find(({ normalised }) =>
    startsAWord(normalised, query),
  );
  if (started) return { item, score: KEYWORD_STARTS, keyword: started.text };
  if (name.includes(query)) {
    return { item, score: NAME_CONTAINS, keyword: null };
  }

  // "key backup" and "chase card" find "Backup key" and "Chase credit card".
  const words = query.split(' ');
  if (words.length < 2) return null;
  const texts = [name, ...keywords.map(({ normalised }) => normalised)];
  return words.every(word => texts.some(text => startsAWord(text, word)))
    ? { item, score: ALL_WORDS_FOUND, keyword: null }
    : null;
}

/** The items a typed word finds, best first; ties keep their given order. */
export function matchSearch<T extends Searchable>(
  items: readonly T[],
  typed: string,
): SearchMatch<T>[] {
  const query = normalise(typed);
  if (!query) return [];
  return items
    .map(item => matchItem(item, query))
    .filter(match => match !== null)
    .sort((a, b) => a.score - b.score);
}
