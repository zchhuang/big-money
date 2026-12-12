/**
 * Where e2e/global-setup.ts leaves the owner's sign-in for the test workers:
 * environment variables of this run only, never written to disk.
 */
export const OWNER_ENV = {
  email: 'E2E_OWNER_EMAIL',
  password: 'E2E_OWNER_PASSWORD',
} as const;

export function getOwnerCredentials() {
  const email = process.env[OWNER_ENV.email];
  const password = process.env[OWNER_ENV.password];
  if (!email || !password) {
    throw new Error('No e2e owner: e2e/global-setup.ts did not run');
  }
  return { email, password };
}
