import {
  groupByPerson,
  isPaidBack,
  knownPeople,
  outstandingIds,
  owedLeft,
} from './money-owed';

const record = (
  id: string,
  person: string,
  amount: number,
  repaid: number,
  date = '2026-12-01',
) => ({ id, person, amount, repaid, date });

describe('money owed calculations', () => {
  it('works out what is left, never below 0', () => {
    expect(owedLeft({ amount: 3000, repaid: 1000 })).toBe(2000);
    expect(owedLeft({ amount: 3000, repaid: 4000 })).toBe(0);
    expect(isPaidBack({ amount: 3000, repaid: 3000 })).toBe(true);
  });

  it('lists only transactions with money still owed', () => {
    expect(
      outstandingIds([
        record('a', 'Sam', 3000, 0),
        record('b', 'Sam', 3000, 3000),
        record('c', 'Alex', 3000, 1000),
      ]),
    ).toEqual(['a', 'c']);
  });

  it('groups what is still owed by person, largest first', () => {
    const groups = groupByPerson([
      record('a', 'Sam', 3000, 0, '2026-12-03'),
      record('b', 'sam ', 1000, 0, '2026-12-01'),
      record('c', 'Alex', 5000, 0),
      record('d', 'Jo', 2000, 2000),
    ]);
    expect(groups.map(({ person, left }) => [person, left])).toEqual([
      ['Alex', 5000],
      ['Sam', 4000],
    ]);
    expect(groups[1].records.map(({ id }) => id)).toEqual(['b', 'a']);
  });

  it('names each person once', () => {
    expect(
      knownPeople([{ person: 'Sam' }, { person: 'sam' }, { person: 'Alex' }]),
    ).toEqual(['Alex', 'sam']);
  });
});
