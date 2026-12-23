import { aYearAfter } from './yearly';

describe('aYearAfter', () => {
  it('keeps the day, and makes February 29 the 28th', () => {
    expect(aYearAfter('2016-03-11')).toBe('2017-03-11');
    expect(aYearAfter('2016-02-29')).toBe('2017-02-28');
  });
});
