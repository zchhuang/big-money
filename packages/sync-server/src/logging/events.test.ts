import { describeError, logUnexpected } from './errors';
import { EVENTS } from './events';
import { formatEvent, log, withLogContext } from './logger';
import { captureLog } from './testing';

// What must never be logged, in the shapes it comes in: a payee, a bank, an
// amount, an email, a token, a provider's sentence, a whole record.
const PRIVATE: unknown[] = [
  'Fixture Market',
  'Fixturemart',
  'FIXTURE MARKET #42',
  'jane@example.com',
  'access-sandbox-9f1c-secret',
  'bmread_0123456789abcdef',
  'the login details of this item have changed',
  'ITEM_LOGIN_REQUIRED for First Fixture Bank',
  '/plaid/items/BxBXxLj1m4HMXBm9WZZmCWVbPjX16EHwv99vp',
  '?code=secret',
  'two\nlines',
  -1250,
  12.5,
  { name: 'Fixture Market' },
  { 'Fixture Market': 3 },
  ['Fixture Market'],
];

const fields = Object.entries(EVENTS).flatMap(([event, known]) =>
  Object.keys(known).map(name => [event, name] as const),
);

describe('what a line may hold', () => {
  it.each(fields)('%s %s takes no private value', (event, name) => {
    for (const value of PRIVATE) {
      // A model's name is typed in Settings and is never a record's.
      if (name === 'model' && /^[\w.-]+$/.test(String(value))) continue;
      const line = formatEvent(event, { [name]: value }, {});
      expect(line).toMatch(
        new RegExp(`^${event.replace('.', '\\.')} ${name}=\\?(?::[?3])?$`),
      );
    }
  });

  it('drops a field and an event that are not listed', () => {
    expect(formatEvent('bank.linked', { bank: 'Fixture Bank' }, {})).toBe(
      'bank.linked',
    );
    for (const event of ['Fixture Bank', 'constructor', '__proto__']) {
      expect(formatEvent(event, {}, {})).toBe('unknown-event');
    }
  });

  it('keeps the IDs that tie lines together to their shape', () => {
    expect(
      formatEvent('bank.linked', {}, { req: '0a1b2c3d', conn: 'Fixture' }),
    ).toBe('bank.linked conn=? req=0a1b2c3d');
  });

  it('adds them to every line of a request or a job, and to no other', async () => {
    const logged = captureLog();
    await withLogContext({ req: '0a1b2c3d' }, async () => {
      await Promise.resolve();
      withLogContext({ conn: '11112222' }, () => log.info('bank.linked', {}));
      log.info('bank.removed', {});
    });
    log.warn('bank.removed', {});
    expect(logged.lines.map(line => line.replace(/^\S+ /, ''))).toEqual([
      'info bank.linked conn=11112222 req=0a1b2c3d',
      'info bank.removed req=0a1b2c3d',
      'warn bank.removed',
    ]);
  });
});

describe('an unexpected error', () => {
  it('is told by its class, code and place, never its message', () => {
    const logged = captureLog();
    const secret = 'Fixture Market 12.50';
    const error = Object.assign(
      new TypeError(`${secret}\n    at fixture (secret.js:1:2)`),
      { code: 'SQLITE_BUSY' },
    );
    logUnexpected('request', error);
    expect(logged.text()).toMatch(
      / error server\.error where=request error=TypeError at=events\.test\.ts:\d+ errno=SQLITE_BUSY$/,
    );
  });

  it.each([
    'Fixture Market',
    null,
    undefined,
    { message: 'Fixture Market', code: 'Fixture Market' },
    Object.assign(new Error('Fixture Market'), {
      name: 'Fixture Market',
      stack: 'Fixture Market',
      code: 'Fixture Market',
    }),
  ])('stays silent about anything else thrown', thrown => {
    const line = formatEvent('server.error', describeError(thrown), {});
    expect(line).not.toContain('Fixture');
  });
});
