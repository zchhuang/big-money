import { businessOf, cleanName, textsIn } from './merchants';
import type { BankTransaction } from './merchants';

const shop: BankTransaction = {
  id: 'canonical-1',
  minor: '-1250',
  isRemoved: false,
  counterparty: { name: 'Fixture Market', kind: 'merchant' },
  transferHint: false,
  isMatchedTransfer: false,
  sourceTexts: ['FIXTURE MARKET 0042 SPRINGFIELD'],
};

describe('which transactions may be asked about', () => {
  it('asks by the name of a business and the direction of the money, and nothing else', () => {
    expect(businessOf(shop)).toEqual({
      business: 'Fixture Market',
      money: 'out',
    });
    expect(businessOf({ ...shop, minor: '1250' })).toEqual({
      business: 'Fixture Market',
      money: 'in',
    });
  });

  it.each<[string, Partial<BankTransaction>]>([
    ['a person', { counterparty: { name: 'Ana Fixture', kind: 'person' } }],
    ['no one the source names', { counterparty: undefined }],
    ['a transfer by its source', { transferHint: true }],
    ['one whose source does not say', { transferHint: undefined }],
    ["one side of the person's own transfer", { isMatchedTransfer: true }],
    ['one the bank took back', { isRemoved: true }],
    ['no money', { minor: '0' }],
    ['no word left in the name', { counterparty: merchant('#4471 12/05') }],
  ])('leaves out %s', (_name, change) => {
    expect(businessOf({ ...shop, ...change })).toBeNull();
  });

  it.each([
    'Venmo',
    'VENMO8812',
    'Zelle',
    'Zelle payment to Ana Fixture',
    'PayPal',
    'PAYPALINST',
    'PP*ANAFIXTURE',
    'Cash App*Ana Fixture',
    'SQC*ANA FIXTURE',
    'Apple Cash',
    'Google Pay',
    'Western Union',
    'Wise',
    'Interac e-Transfer',
    'Online transfer 88',
    'XFER to savings',
  ])('leaves out %s, as the name or anywhere in the bank record', text => {
    expect(businessOf({ ...shop, counterparty: merchant(text) })).toBeNull();
    // Recognized as a business, but the raw text says how it was paid.
    expect(businessOf({ ...shop, sourceTexts: ['x', text] })).toBeNull();
  });

  it.each(['Gazelle Bikes', 'Firewire Surf', 'Otherwise Brewing'])(
    'still asks about %s',
    name => {
      expect(
        businessOf({ ...shop, counterparty: merchant(name) })?.business,
      ).toBe(name);
    },
  );

  it('finds every text in a raw record', () => {
    expect(
      textsIn({ a: 'one', b: [{ c: 'two', d: 3 }, null], e: { f: ['three'] } }),
    ).toEqual(['one', 'two', 'three']);
  });
});

function merchant(name: string) {
  return { name, kind: 'merchant' as const };
}

describe('the name that is sent', () => {
  it.each([
    ['FIXTURE MART #00412 SPRINGFIELD', 'FIXTURE MART SPRINGFIELD'],
    ['Fixture Phone 800-555-0199', 'Fixture Phone'],
    ['FIXTURE CAFE 12/05/2026 $14.50', 'FIXTURE CAFE'],
    ['FIXTURE CAFE 2026-12-05 1,214.50', 'FIXTURE CAFE'],
    ['FXMZN Mktp US*2K4T31QZ', 'FXMZN Mktp US'],
    ['FIXTURE GYM XXXX4471', 'FIXTURE GYM'],
    ['FIXTURE STORE ana@example.com', 'FIXTURE STORE'],
    ['Fixture‮\nShop', 'Fixture Shop'],
    ['Forever 21', 'Forever 21'],
    ['7-Eleven', '7-Eleven'],
    ['STUDIO54', 'STUDIO54'],
    ['3M', null],
  ])('%j is sent as %j', (name, sent) => {
    expect(cleanName(name)).toBe(sent);
  });
});
