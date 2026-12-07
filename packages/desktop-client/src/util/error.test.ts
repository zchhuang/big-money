import { describe, expect, it } from 'vitest';

import { APP_NAME } from '#appName';

import { getTestKeyError } from './error';

describe('getTestKeyError', () => {
  it('names the app in the old-key-style message', () => {
    const message = getTestKeyError({ reason: 'old-key-style' });

    expect(message).toContain(`older version of ${APP_NAME}`);
    expect(message).not.toContain('{{appName}}');
  });
});
