import { afterEach, describe, expect, it } from 'vitest';

import { findMatches } from './findMatches';

function find(html: string, typed: string) {
  document.body.innerHTML = html;
  return findMatches(document.body, typed).map(String);
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('findMatches', () => {
  it('finds every match, whatever the case or accents', () => {
    expect(find('<p>Café, cafe</p><p>CAFETERIA</p>', 'cafe')).toEqual([
      'Café',
      'cafe',
      'CAFE',
    ]);
  });

  it('finds a figure by a typed minus sign', () => {
    expect(find('<p>−313,500.00</p>', '-313,5')).toEqual(['−313,5']);
  });

  it('finds text split by inline elements, but not across blocks', () => {
    expect(find('<p>1,2<b>34</b>.56</p>', '1,234.5')).toEqual(['1,234.5']);
    expect(find('<div>Net</div><div>worth</div>', 'networth')).toEqual([]);
  });

  it('skips what is not page content', () => {
    expect(
      find('<p data-find-ignore>Budget</p><style>Budget</style>', 'budget'),
    ).toEqual([]);
  });

  it('finds nothing for an empty search', () => {
    expect(find('<p>a b</p>', ' ')).toEqual([]);
  });
});
