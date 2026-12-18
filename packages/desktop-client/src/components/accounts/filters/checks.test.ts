import { checkFilter } from './checks';

describe('checkFilter: owed to me', () => {
  it('keeps the transactions someone still owes back', () => {
    expect(checkFilter('owed', [], ['a', 'b'])).toEqual({
      $or: [{ id: { $oneof: ['a', 'b'] } }],
    });
  });

  it('keeps none when nobody owes anything', () => {
    expect(checkFilter('owed', ['suggested'], [])).toEqual({
      id: { $eq: null },
    });
  });

  it('splits a long list so SQLite can take it', () => {
    const ids = Array.from({ length: 900 }, (_, i) => `t${i}`);
    const filter = checkFilter('owed', [], ids) as {
      $or: Array<{ id: { $oneof: string[] } }>;
    };
    expect(filter.$or.map(part => part.id.$oneof.length)).toEqual([
      400, 400, 100,
    ]);
  });
});
