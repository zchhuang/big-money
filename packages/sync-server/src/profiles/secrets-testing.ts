import { randomBytes } from 'node:crypto';

import { afterEach, beforeEach, vi } from 'vitest';

import { getAccountDb } from '#account-db';
import { secretsService } from '#services/secrets-service';

import { createProfileService } from './service';

// For tests on the server's account database: a server key for connector
// secrets while each test runs, and no secrets left behind.
const testKey = randomBytes(32).toString('base64');

export function withConnectorSecretsKey() {
  beforeEach(() => {
    vi.stubEnv('PLAID_ENCRYPTION_KEY', testKey);
  });
  afterEach(() => {
    getAccountDb().mutate('DELETE FROM profile_secrets');
    vi.unstubAllEnvs();
  });
}

// A test user's personal profile, created on first use as the middleware does.
export function profileOf(userId: string): string {
  return createProfileService(getAccountDb().db).ensurePersonalProfile(userId);
}

// One test user's connector secrets.
export function secretsOf(userId: string) {
  return {
    get: (name: string) => secretsService.get(name, profileOf(userId)),
    set: (name: string, value: string | null) =>
      value == null
        ? secretsService.reset(name, profileOf(userId))
        : secretsService.set(name, value, profileOf(userId)),
    reset: (name: string) => secretsService.reset(name, profileOf(userId)),
  };
}
