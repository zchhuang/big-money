import { Decrypter, Encrypter } from 'age-encryption';

import { canMakeBackupKey, makeBackupKey } from './serverBackupKey';

describe('the server backup key made in the app', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('makes a key file whose public key opens what it encrypts', async () => {
    vi.stubGlobal('isSecureContext', true);
    const key = await makeBackupKey(new Date('2026-12-12T12:00:00.000Z'));
    const [created, publicLine, identity] = key.fileText.trimEnd().split('\n');
    expect(created).toBe('# created: 2026-12-12T12:00:00.000Z');
    expect(publicLine).toBe(`# public key: ${key.recipient}`);
    expect(key.recipient).toMatch(/^age1[0-9a-z]{58}$/);
    expect(identity).toMatch(/^AGE-SECRET-KEY-1[0-9A-Z]{58}$/);

    const encrypter = new Encrypter();
    encrypter.addRecipient(key.recipient);
    const sealed = await encrypter.encrypt('fixture');
    const decrypter = new Decrypter();
    decrypter.addIdentity(identity);
    expect(await decrypter.decrypt(sealed, 'text')).toBe('fixture');
  });

  it('refuses outside a secure context, as over plain HTTP, rather than fall back', async () => {
    vi.stubGlobal('isSecureContext', false);
    expect(canMakeBackupKey()).toBe(false);
    await expect(makeBackupKey()).rejects.toThrow('insecure-context');
    // WebCrypto missing counts the same, whatever the flag says.
    expect(canMakeBackupKey({ isSecureContext: true })).toBe(false);
  });
});
