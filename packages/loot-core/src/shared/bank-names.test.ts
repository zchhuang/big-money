import { tidyBankName } from './bank-names';

describe('tidyBankName', () => {
  test.each([
    ['SQ *BLUE BTL 0423', 'BLUE BTL'],
    ['Tst* The Copper Ladle', 'The Copper Ladle'],
    ['WEGMANS #88', 'WEGMANS'],
    ['H-E-B #455', 'H-E-B'],
    ['SAFEWAY #1771 SPRINGFIELD', 'SAFEWAY SPRINGFIELD'],
    ["MCDONALD'S F11482", "MCDONALD'S"],
    ['HULU 877-8244858 CA', 'HULU'],
    ['AIRBNB * HMXK2R9TQ4', 'AIRBNB'],
    ['AMZN Mktp US*2K4T31QZ0', 'AMZN Mktp US'],
    ['DEBIT CHECK CARD WHOLEFDS 10482', 'DEBIT CHECK CARD WHOLEFDS'],
  ])('tidies %s', (name, tidy) => {
    expect(tidyBankName(name)).toBe(tidy);
  });

  test.each([
    // Part of the name.
    'The Larder 1920',
    'Forever 21',
    '99 RANCH MARKET',
    '1-800-FLOWERS.COM',
    'SQUARE ONE',
    // The number tells two of them apart.
    'CHECK 1023',
    'TRANSFER TO 4471',
    'LOAN PAYMENT 88120',
    'PAYPAL *JSMITH 4029357733',
    // Nothing would be left.
    '#4471',
    '',
  ])('leaves %s as it is', name => {
    expect(tidyBankName(name)).toBe(name);
  });
});
