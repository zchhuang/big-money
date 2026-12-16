import { businessOf, cleanName, nameOf, textsIn } from './merchants';
import type { BankTransaction } from './merchants';

const shop: BankTransaction = {
  id: 'canonical-1',
  minor: '-1250',
  isRemoved: false,
  counterparty: merchant('Fixture Market'),
  description: 'FIXTURE MARKET 0042 SPRINGFIELD',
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
    // A name with no entity can be whatever the bank wrote, a person included.
    [
      'a name the source did not recognize',
      { counterparty: { name: 'Jane Doe', kind: 'merchant' } },
    ],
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
    'Check 1042 Jane Doe',
    'CHK#1042',
    'ACH FROM JANE DOE',
    'ACH CREDIT FROM JANE DOE',
    'BILL PAY JANE DOE',
    'BILLPAY JANE DOE',
    'BILL PYMT JANE DOE',
    'Zel*Jane',
  ])('leaves out %s, as the name or anywhere in the bank record', text => {
    expect(businessOf({ ...shop, counterparty: merchant(text) })).toBeNull();
    // Recognized as a business, but the raw text says how it was paid.
    expect(businessOf({ ...shop, sourceTexts: ['x', text] })).toBeNull();
  });

  it('asks a local model about unrecognized businesses too, by the same wording', () => {
    const local = (name: string) =>
      businessOf(
        { ...shop, counterparty: { name, kind: 'merchant' } },
        { recognizedOnly: false },
      );
    expect(local('Fixture Corner Shop')?.business).toBe('Fixture Corner Shop');
    expect(local('BILL PAY JANE DOE')).toBeNull();
    expect(local('Zel*Jane')).toBeNull();
  });

  it.each([
    ['ATT', 'ATT*BILL PAYMENT'],
    ['AT&T', 'ATT*BILL PAYMENT 800-288-2020 TX'],
    ['AT&T', 'ONLINE BILL PAYMENT AT&T'],
    ['Fixture Power & Light', 'BILL PAY FIXTURE POWER'],
    ['Fixture Power & Light', 'FIXTURE POWER BILL PYMT WEB ID: 4471'],
  ])('still asks about %s, whose bank text says %j', (name, text) => {
    const row = { ...shop, sourceTexts: [text] };
    expect(businessOf({ ...row, counterparty: merchant(name) })).not.toBeNull();
    // Without an entity nobody vouches for who is being paid.
    expect(
      businessOf(
        { ...row, counterparty: { name, kind: 'merchant' } },
        { recognizedOnly: false },
      ),
    ).toBeNull();
  });

  it.each([
    ['AT&T', 'BILL PAY JANE DOE'],
    ['AT&T', 'ATT BILL PAYMENT TO JANE DOE'],
    ['AT&T', 'BILL PAY ATT JANE DOE'],
    ['Fixture Bank', 'FIXTURE BANK ONLINE BILL PAY J DOE'],
    ['Fixture Bank', 'BILL PAYMENT FIXTURE BANK; BILL PAY JANE DOE'],
    ['BILL PAY JANE DOE', 'x'],
  ])('leaves out %s when the text is %j', (name, text) => {
    expect(
      businessOf({
        ...shop,
        counterparty: merchant(name),
        sourceTexts: [text],
      }),
    ).toBeNull();
  });

  it('still asks when the bank says it was paid by check card', () => {
    const sourceTexts = ['CHECK CARD PURCHASE FIXTURE MARKET', 'CHECKCARD 12'];
    expect(businessOf({ ...shop, sourceTexts })).not.toBeNull();
  });

  it.each([
    'Gazelle Bikes',
    'Firewire Surf',
    'Otherwise Brewing',
    'Checkers Diner',
  ])('still asks about %s', name => {
    expect(
      businessOf({ ...shop, counterparty: merchant(name) })?.business,
    ).toBe(name);
  });

  it('finds every text in a raw record', () => {
    expect(
      textsIn({ a: 'one', b: [{ c: 'two', d: 3 }, null], e: { f: ['three'] } }),
    ).toEqual(['one', 'two', 'three']);
  });
});

function merchant(name: string) {
  return { name, kind: 'merchant' as const, entityId: `entity-${name}` };
}

describe('once every name may be sent', () => {
  it.each<[string, Partial<BankTransaction>, string]>([
    ['a recognized business', {}, 'Fixture Market'],
    [
      'a person',
      { counterparty: { name: 'Ana Fixture', kind: 'person' } },
      'Ana Fixture',
    ],
    [
      'the wording when no one is named, without its numbers',
      {
        counterparty: undefined,
        transferHint: true,
        description: 'Zelle payment to Ana Fixture 12/05 #4471882',
      },
      'Zelle payment to Ana Fixture',
    ],
    [
      'the wording when the name has no word in it',
      { counterparty: merchant('#4471 12/05') },
      'FIXTURE MARKET 0042 SPRINGFIELD',
    ],
  ])('asks about %s', (_name, change, business) => {
    const item = nameOf({ ...shop, ...change });
    expect(item?.money).toBe('out');
    expect(item?.business.replace(/ 0042/, '')).toBe(
      business.replace(/ 0042/, ''),
    );
  });

  it.each<[string, Partial<BankTransaction>]>([
    ["one side of the person's own transfer", { isMatchedTransfer: true }],
    ['one the bank took back', { isRemoved: true }],
    ['no money', { minor: '0' }],
    ['no word anywhere', { counterparty: undefined, description: '#4471' }],
  ])('still leaves out %s', (_name, change) => {
    expect(nameOf({ ...shop, ...change })).toBeNull();
  });
});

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
    ['FIXTURE CAFE 05DEC', 'FIXTURE CAFE'],
    ['FIXTURE CAFE 05 DEC 2026', 'FIXTURE CAFE'],
    ['FIXTURE CAFE Dec 5', 'FIXTURE CAFE'],
    ['FIXTURE CAFE 14 USD', 'FIXTURE CAFE'],
    ['FIXTURE CAFE EUR 14.5', 'FIXTURE CAFE'],
    ['FIXTURE CAFE CARD 123', 'FIXTURE CAFE'],
    ['FIXTURE CAFE ACCT #12', 'FIXTURE CAFE'],
    ['Fixture Market 12', 'Fixture Market 12'],
    ['Decor 8', 'Decor 8'],
    ['Forever 21', 'Forever 21'],
    ['7-Eleven', '7-Eleven'],
    ['STUDIO54', 'STUDIO54'],
    ['3M', null],
  ])('%j is sent as %j', (name, sent) => {
    expect(cleanName(name)).toBe(sent);
  });
});
