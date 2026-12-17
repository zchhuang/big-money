import type { AiFailure, AiSettings } from '@actual-app/core/types/models';

/** What stands in the way of asking, as the server would say it. */
export function whyNotAsk(settings: AiSettings): AiFailure | null {
  if (!settings.enabled) return { reason: 'off', problem: null };
  return settings.provider === 'gemini' &&
    settings.geminiTier === 'free' &&
    !settings.freeMerchantConsent
    ? { reason: 'not-allowed', problem: 'consent-needed' }
    : null;
}
