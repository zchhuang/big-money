import createDebug from 'debug';
import { PluggyClient } from 'pluggy-sdk';

import { SecretName, secretsService } from '#services/secrets-service';

const debugSensitive = createDebug('actual-sensitive:pluggy');

const pluggyClients = new Map();

// Every value is the financial profile's own (docs/big-money/PROFILES.md).
function hasCredentials(profileId) {
  return !!(
    secretsService.get(SecretName.pluggyai_clientId, profileId) &&
    secretsService.get(SecretName.pluggyai_clientSecret, profileId) &&
    secretsService.get(SecretName.pluggyai_itemIds, profileId)
  );
}

// 'global' keeps today's app working: it sends no budget for the profile's
// own secrets (slice 2b renames this).
function getCredentialSource(profileId) {
  return hasCredentials(profileId) ? 'global' : null;
}

function getPluggyClient(profileId) {
  if (!hasCredentials(profileId)) {
    throw new Error('Pluggy credentials are not configured');
  }
  const clientId = secretsService.get(SecretName.pluggyai_clientId, profileId);
  const clientSecret = secretsService.get(
    SecretName.pluggyai_clientSecret,
    profileId,
  );
  const cacheKey = JSON.stringify({ profileId, clientId, clientSecret });
  let pluggyClient = pluggyClients.get(cacheKey);
  if (!pluggyClient) {
    pluggyClient = new PluggyClient({
      clientId,
      clientSecret,
    });
    pluggyClients.set(cacheKey, pluggyClient);
  }

  return pluggyClient;
}

export const pluggyaiService = {
  isConfigured: profileId => getCredentialSource(profileId) != null,

  getCredentialSource,

  getAccountsByItemId: async (itemId, profileId) => {
    try {
      const client = getPluggyClient(profileId);
      const { results, total, ...rest } = await client.fetchAccounts(itemId);
      return {
        results,
        total,
        ...rest,
        hasError: false,
        errors: {},
      };
    } catch (error) {
      console.error('Error fetching accounts');
      debugSensitive('Error fetching accounts: %O', error);
      throw error;
    }
  },
  getAccountById: async (accountId, profileId) => {
    try {
      const client = getPluggyClient(profileId);
      const account = await client.fetchAccount(accountId);
      return {
        ...account,
        hasError: false,
        errors: {},
      };
    } catch (error) {
      console.error('Error fetching account');
      debugSensitive('Error fetching account: %O', error);
      throw error;
    }
  },

  getTransactionsByAccountId: async (accountId, startDate, profileId) => {
    try {
      const client = getPluggyClient(profileId);

      const account = await pluggyaiService.getAccountById(
        accountId,
        profileId,
      );

      // the sandbox data doesn't move the dates automatically so the
      // transactions are often older than 90 days. The owner on one of the
      // sandbox accounts is set to John Doe so in these cases we'll ignore
      // the start date.
      const sandboxAccount = account.owner === 'John Doe';

      if (sandboxAccount) startDate = '2000-01-01';

      let transactions = await client.fetchAllTransactions(accountId, {
        dateFrom: startDate,
      });

      if (sandboxAccount) {
        transactions = transactions.map(t => ({
          ...t,
          sandbox: true,
        }));
      }

      return {
        ...transactions,
        hasError: false,
        errors: {},
      };
    } catch (error) {
      console.error('Error fetching transactions');
      debugSensitive('Error fetching transactions: %O', error);
      throw error;
    }
  },
};
