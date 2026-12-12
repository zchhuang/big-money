import { counterpartyOf } from './counterparty';

describe('counterpartyOf', () => {
  it('trims the name and collapses its runs of spaces', () => {
    expect(counterpartyOf(' Test \t Person\n', 'person')).toEqual({
      name: 'Test Person',
      kind: 'person',
    });
  });

  it('keeps an entity ID, and leaves out an empty one', () => {
    expect(counterpartyOf('Fixture Shop', 'merchant', 'e-1')).toEqual({
      name: 'Fixture Shop',
      kind: 'merchant',
      entityId: 'e-1',
    });
    expect(counterpartyOf('Fixture Shop', 'merchant', '')).toEqual({
      name: 'Fixture Shop',
      kind: 'merchant',
    });
  });

  it.each([null, undefined, '', '   '])('names nobody for %j', name => {
    expect(counterpartyOf(name, 'person')).toBeUndefined();
  });
});
