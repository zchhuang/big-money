import {
  isLeftOutOfMonth,
  isOutsideMonth,
  parseDismissedSpending,
  parseOutsideMonthGroups,
  parseSortedSpending,
  serializeDismissedSpending,
  serializeOutsideMonthGroups,
  serializeSortedSpending,
} from './outside-month';

describe('groups outside the month', () => {
  it('reads what it wrote', () => {
    const value = serializeOutsideMonthGroups(['b', 'a', 'b']);
    expect(value).toBe('["a","b"]');
    expect([...parseOutsideMonthGroups(value)]).toEqual(['a', 'b']);
  });

  it('reads nothing from a missing or broken value', () => {
    expect(parseOutsideMonthGroups(undefined).size).toBe(0);
    expect(parseOutsideMonthGroups('not json').size).toBe(0);
    expect(parseOutsideMonthGroups('{"a":1}').size).toBe(0);
    expect([...parseOutsideMonthGroups('["a", 3, ""]')]).toEqual(['a']);
  });

  it('says whether a group is outside', () => {
    const outside = parseOutsideMonthGroups('["g1"]');
    expect(isOutsideMonth('g1', outside)).toBe(true);
    expect(isOutsideMonth('g2', outside)).toBe(false);
    expect(isOutsideMonth(null, outside)).toBe(false);
  });
});

describe('sorted spending', () => {
  it('reads what it wrote', () => {
    const value = serializeSortedSpending({ t2: 'oneOff', t1: 'moved' });
    expect(value).toBe('{"t1":"moved","t2":"oneOff"}');
    expect(parseSortedSpending(value)).toEqual({ t1: 'moved', t2: 'oneOff' });
  });

  it('drops what it cannot read', () => {
    expect(parseSortedSpending(undefined)).toEqual({});
    expect(parseSortedSpending('[1]')).toEqual({});
    expect(
      parseSortedSpending('{"t1":"yearly","t2":"rent","":"usual","t3":4}'),
    ).toEqual({ t1: 'yearly' });
  });

  it('leaves out of a usual month all but usual', () => {
    expect(isLeftOutOfMonth('usual')).toBe(false);
    expect(isLeftOutOfMonth(undefined)).toBe(false);
    expect(isLeftOutOfMonth('yearly')).toBe(true);
    expect(isLeftOutOfMonth('oneOff')).toBe(true);
    expect(isLeftOutOfMonth('moved')).toBe(true);
  });
});

describe('dismissed spending', () => {
  it('reads what it wrote, and nothing from a broken value', () => {
    const value = serializeDismissedSpending(['t2', 't1', 't2']);
    expect([...parseDismissedSpending(value)]).toEqual(['t1', 't2']);
    expect(parseDismissedSpending(undefined).size).toBe(0);
    expect(parseDismissedSpending('{').size).toBe(0);
  });
});
