import type { AiFailure } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

/** Why no more names came, and whether Settings can mend it. */
export function describeNamesStopped(
  t: TFunction,
  { reason, problem }: AiFailure,
): { text: string; isFixedInSettings: boolean } {
  if (reason === 'off') {
    return {
      text: t('AI is off. Turn it on in Settings to get names suggested.'),
      isFixedInSettings: true,
    };
  }
  if (reason === 'no-server') {
    return {
      text: t('Your server could not be asked for names. Try again later.'),
      isFixedInSettings: false,
    };
  }
  switch (problem) {
    case 'consent-needed':
      return {
        text: t(
          'AI needs your permission in Settings before it may see business names.',
        ),
        isFixedInSettings: true,
      };
    case 'daily-cap':
      return {
        text: t("Today's limit of AI calls is used up. Try again tomorrow."),
        isFixedInSettings: true,
      };
    case 'provider-quota':
      return {
        text: t(
          "Google's daily limit for AI calls is used up. Try again after midnight Pacific time.",
        ),
        isFixedInSettings: false,
      };
    case 'key-missing':
    case 'key-refused':
    case 'billing':
    case 'model-missing':
    case 'model-unknown':
    case 'address-missing':
    case 'address-not-local':
    case 'address-owner-only':
    case 'request-refused':
    case 'redirected':
      return {
        text: t(
          'AI is not working. The connection test in Settings says what is wrong.',
        ),
        isFixedInSettings: true,
      };
    default:
      return {
        text: t('The AI is not answering at the moment. Try again later.'),
        isFixedInSettings: false,
      };
  }
}
