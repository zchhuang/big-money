import { getAccountDb } from '#account-db';
import { readEncryptionKey } from '#plaid/user-ownership-migration';
import { currentProfileId } from '#profiles/request-scope';
import { createProfileSecrets } from '#profiles/secrets';

/**
 * An enum of valid secret names.
 * @readonly
 * @enum {string}
 */
export const SecretName = {
  gocardless_secretId: 'gocardless_secretId',
  gocardless_secretKey: 'gocardless_secretKey',
  simplefin_token: 'simplefin_token',
  simplefin_accessKey: 'simplefin_accessKey',
  pluggyai_clientId: 'pluggyai_clientId',
  pluggyai_clientSecret: 'pluggyai_clientSecret',
  pluggyai_itemIds: 'pluggyai_itemIds',
  akahu_userToken: 'akahu_userToken',
  akahu_appToken: 'akahu_appToken',
  enablebanking_applicationId: 'enablebanking_applicationId',
  enablebanking_secretKey: 'enablebanking_secretKey',
  tiingo_apiKey: 'tiingo_apiKey',
  alphavantage_apiKey: 'alphavantage_apiKey',
};

// Each financial profile has its own secrets, sealed with the server key
// (profiles/secrets.ts). A call names the profile, or runs inside the request's
// profile scope (requireProfileMiddleware); with neither it fails.
function profileSecrets(profileId) {
  if (typeof profileId !== 'string' || !profileId) {
    throw new Error('A financial profile is required for connector secrets');
  }
  return createProfileSecrets(getAccountDb().db, readEncryptionKey());
}

/**
 * A service for the connector secrets of one financial profile.
 */
export const secretsService = {
  /**
   * @param {SecretName} name
   * @param {string=} profileId - Defaults to the request's profile.
   * @returns {string|null} The value, or null when the profile has none.
   */
  get: (name, profileId = currentProfileId()) =>
    profileSecrets(profileId).get(profileId, name),

  /**
   * @param {SecretName} name
   * @param {string} value
   * @param {string=} profileId - Defaults to the request's profile.
   */
  set: (name, value, profileId = currentProfileId()) =>
    profileSecrets(profileId).set(profileId, name, value),

  /**
   * @param {SecretName} name
   * @param {string=} profileId - Defaults to the request's profile.
   * @returns {number} How many were removed.
   */
  reset: (name, profileId = currentProfileId()) =>
    profileSecrets(profileId).reset(profileId, name),

  /**
   * @param {SecretName} name
   * @param {string=} profileId - Defaults to the request's profile.
   * @returns {boolean}
   */
  exists: (name, profileId = currentProfileId()) =>
    secretsService.get(name, profileId) !== null,
};
