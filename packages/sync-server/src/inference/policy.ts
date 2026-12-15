// What each provider may be sent (plans/w11-model-layer.md decision 5). Pure.
import type { DataClass, Failure, InferenceSettings } from './models';

/** `ask`: only once the owner has agreed to it. */
type Rule = 'yes' | 'ask' | 'never';

const RULES: Record<
  'gemini-free' | 'gemini-paid' | 'local',
  Record<DataClass, Rule>
> = {
  'gemini-free': { none: 'yes', merchant: 'ask', financial: 'never' },
  'gemini-paid': { none: 'yes', merchant: 'yes', financial: 'ask' },
  local: { none: 'yes', merchant: 'yes', financial: 'yes' },
};

/**
 * Why the chosen provider may not be sent `dataClass`, or null when it may.
 * Only business names on the free tier have a question to agree to. Nothing
 * asks about `financial` yet, so there `ask` is refused.
 */
export function refusalFor(
  settings: Pick<
    InferenceSettings,
    'provider' | 'geminiTier' | 'freeMerchantConsent'
  >,
  dataClass: DataClass,
): Failure | null {
  const to =
    settings.provider === 'local'
      ? 'local'
      : settings.geminiTier === 'paid'
        ? 'gemini-paid'
        : 'gemini-free';
  if (RULES[to][dataClass] === 'yes') return null;
  if (to === 'gemini-free' && dataClass === 'merchant') {
    return settings.freeMerchantConsent
      ? null
      : { reason: 'not-allowed', problem: 'consent-needed' };
  }
  return { reason: 'not-allowed', problem: null };
}
