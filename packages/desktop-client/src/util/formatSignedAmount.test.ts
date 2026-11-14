import { formatSignedAmount } from './formatSignedAmount';

describe('formatSignedAmount', () => {
  it('distinguishes money in and money out without relying on color', () => {
    expect(formatSignedAmount(123456)).toBe('+1,234.56');
    expect(formatSignedAmount(-123456)).toBe('−1,234.56');
  });

  it('keeps cents and displays zero without a direction', () => {
    expect(formatSignedAmount(1)).toBe('+0.01');
    expect(formatSignedAmount(-1)).toBe('−0.01');
    expect(formatSignedAmount(0)).toBe('0.00');
    expect(formatSignedAmount(-0)).toBe('0.00');
  });
});
