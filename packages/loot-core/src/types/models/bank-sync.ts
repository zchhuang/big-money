export const SYNC_PROVIDERS = [
  'goCardless',
  'simpleFin',
  'pluggyai',
  'enableBanking',
  'akahu',
] as const;

export type BankSyncProviders = (typeof SYNC_PROVIDERS)[number];
// Connector credentials belong to the signed-in person's financial profile.
export type BankSyncCredentialSource = 'profile';
export type BankSyncProviderStatus = {
  configured?: boolean;
  source?: BankSyncCredentialSource;
  error?: string;
};
