import { format } from 'node:util';

import createDebug from 'debug';

import { secretsOf, withConnectorSecretsKey } from '#profiles/secrets-testing';
import { SecretName } from '#services/secrets-service';

withConnectorSecretsKey();
// 'valid-token' is genericAdmin's session.
const secretsService = secretsOf('genericAdmin');

it('does not log stored secret values even with all debugging enabled', () => {
  const previous = createDebug.disable();
  createDebug.enable('*');
  const log = vi.spyOn(createDebug, 'log').mockImplementation(() => undefined);
  const secret = 'private-stored-token';
  try {
    secretsService.set(SecretName.tiingo_apiKey, secret);
    expect(secretsService.get(SecretName.tiingo_apiKey)).toBe(secret);
    const output = log.mock.calls.map(args => format(...args)).join('\n');
    expect(output).not.toContain(secret);
  } finally {
    secretsService.reset(SecretName.tiingo_apiKey);
    log.mockRestore();
    createDebug.enable(previous);
  }
});
