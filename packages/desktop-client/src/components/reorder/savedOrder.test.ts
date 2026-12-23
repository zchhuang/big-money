import { applyOrder, mergeOrder, moveTo, parseOrder } from './savedOrder';

describe('parseOrder', () => {
  it.each([undefined, '', '{', '{"a":1}', 'null'])(
    'reads %s as no order',
    value => {
      expect(parseOrder(value)).toEqual([]);
    },
  );

  it('keeps each id once and drops what is not an id', () => {
    expect(parseOrder('["b","a",3,"b"]')).toEqual(['b', 'a']);
  });
});

describe('applyOrder', () => {
  it('puts what the order does not name last, as it came', () => {
    const sorted = applyOrder(['new-2', 'a', 'new-1', 'b'], id => id, [
      'b',
      'gone',
      'a',
    ]);
    expect(sorted).toEqual(['b', 'a', 'new-2', 'new-1']);
  });
});

describe('mergeOrder', () => {
  it('leaves the ones that were not shown in their places', () => {
    expect(mergeOrder(['a', 'hidden', 'b', 'c'], ['c', 'a', 'b'])).toEqual([
      'c',
      'hidden',
      'a',
      'b',
    ]);
  });

  it('keeps the new order when some were not saved before', () => {
    expect(mergeOrder(['b', 'other'], ['new', 'b', 'last'])).toEqual([
      'new',
      'other',
      'b',
      'last',
    ]);
  });
});

describe('moveTo', () => {
  it.each([
    ['a', 3, ['b', 'c', 'a']],
    ['c', 0, ['c', 'a', 'b']],
    ['a', 1, ['a', 'b', 'c']],
    ['b', 1, ['a', 'b', 'c']],
    ['b', 3, ['a', 'c', 'b']],
  ])('puts %s at %i', (id, index, expected) => {
    expect(moveTo(['a', 'b', 'c'], id, index)).toEqual(expected);
  });
});
