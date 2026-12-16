import { describe, expect, it } from 'vitest';

import { matchSearch } from './matchSearch';

const items = [
  { name: 'Wealth', keywords: ['net worth', 'assets'] },
  { name: 'Server backups', keywords: ['backup key', 'restore'] },
  { name: 'Backups', keywords: ['restore'] },
  { name: 'Café Crème' },
  { name: 'Chase credit card' },
];
const names = (typed: string) =>
  matchSearch(items, typed).map(({ item }) => item.name);

describe('matchSearch', () => {
  it('finds nothing for an empty search', () => {
    expect(names('  ')).toEqual([]);
  });

  it('puts the best name first', () => {
    expect(names('backup')).toEqual(['Backups', 'Server backups']);
  });

  it('finds an item by another word for it, and says which', () => {
    expect(matchSearch(items, 'net w')).toEqual([
      expect.objectContaining({ item: items[0], keyword: 'net worth' }),
    ]);
    expect(matchSearch(items, 'wealth')[0].keyword).toBeNull();
  });

  it('ignores case, accents and extra spaces', () => {
    expect(names(' CAFE  creme ')).toEqual(['Café Crème']);
  });

  it('finds words in any order', () => {
    expect(names('card chase')).toEqual(['Chase credit card']);
    expect(names('key backup')).toEqual(['Server backups']);
    expect(names('card fidelity')).toEqual([]);
  });

  it('matches a keyword only from the start of a word', () => {
    expect(names('orth')).toEqual([]);
  });
});
