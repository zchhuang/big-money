import type { TFunction } from 'i18next';

/** Messages for the reasons the account server gives on sign-up and log-in. */
export function getAccountErrorMessage(error: string, t: TFunction): string {
  switch (error) {
    case 'invalid-login':
      return t('That email and password do not match an account.');
    case 'invalid-email':
      return t('Enter a valid email address.');
    case 'invalid-password':
      return t('Use a password of at least 12 characters.');
    case 'password-match':
      return t('The passwords do not match.');
    case 'email-taken':
      return t('An account with that email already exists. Log in instead.');
    case 'claim-password-required':
      return t('The server password is not correct.');
    case 'needs-operator':
      return t(
        'This server was set up before accounts. Ask the person who runs it to move it over before signing up.',
      );
    case 'too-many-requests':
      return t('Too many attempts. Wait a few minutes and try again.');
    case 'network-failure':
      return t('Cannot reach the server. Check your connection.');
    default:
      return t('Something went wrong ({{error}}). Try again.', { error });
  }
}
