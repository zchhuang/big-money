import type { AiTestResult } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

/** Why an AI setting could not be saved, in plain words. */
export function aiRefusalText(t: TFunction, reason: string): string {
  switch (reason) {
    case 'invalid-gemini-key':
      return t('That does not look like an API key. Copy the whole key again.');
    case 'invalid-model':
      return t('That is not a model name. Copy it exactly, with no spaces.');
    case 'cloud-model':
      return t(
        "Ollama runs that model in its own cloud, not on your server. Choose one without 'cloud' after the colon.",
      );
    case 'invalid-daily-cap':
      return t('Choose a whole number from 1 to 10,000.');
    case 'invalid-local-address':
      return t('Give the address only, such as http://localhost:11434.');
    case 'local-address-not-private':
      return t(
        'That address is on the public internet. A local model runs on this server or your own network.',
      );
    case 'local-address-owner-only':
      return t('Only the server owner can use a local model.');
    case 'network-failure':
    case 'no-server':
      return t(
        'The server could not be reached. Check your connection and try again.',
      );
    case 'unauthorized':
    case 'token-expired':
      return t('You are signed out. Sign in again and try again.');
    default:
      return t('Something went wrong on the server. Try again.');
  }
}

/** Why a test got no answer, and what to do about it. */
export function aiTestFailureText(
  t: TFunction,
  result: Extract<AiTestResult, { status: 'none' }>,
  isGemini: boolean,
): string {
  switch (result.problem) {
    case 'key-missing':
      return t('Add an API key first.');
    case 'key-refused':
      return t('Google refused the API key. Check it, or make a new one.');
    case 'billing':
      return t(
        "Google wants the project's billing looked at before it answers.",
      );
    case 'address-missing':
    case 'model-missing':
      return t("Add the local server's address and a model first.");
    case 'model-unknown':
      return t('The provider does not have this model. Check the model name.');
    case 'request-refused':
      return isGemini
        ? t('Google refused the request. Check the API key and the model name.')
        : t('The local server refused the request. Check the model name.');
    case 'daily-cap':
      return t("Today's limit of calls is used up. Raise it, or wait a day.");
    case 'provider-quota':
      return t(
        "Google's daily limit for this project is used up. It resets at midnight Pacific time.",
      );
    case 'provider-busy':
      return t('Too many requests at the moment. Try again in a minute.');
    case 'timeout':
      return t('The model took too long to answer. Try again.');
    case 'unreachable':
      return isGemini
        ? t("The server could not reach Google. Check the server's connection.")
        : t('Nothing answered at that address. Is the model server running?');
    case 'address-not-local':
      return t(
        'That name leads to the public internet, so nothing was sent. Use a server on your own network.',
      );
    case 'address-owner-only':
      return t('Only the server owner can use a local model.');
    case 'redirected':
      return t(
        'The provider sent the request on to another address, so it was stopped.',
      );
    case 'provider-error':
      return t('The provider had a problem of its own. Try again later.');
    default:
      return result.reason === 'invalid-output'
        ? t(
            'The model answered, but not in the form asked for. Try another model.',
          )
        : t('The test did not work. Try again.');
  }
}
