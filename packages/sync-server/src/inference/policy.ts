// What each provider may be sent (plans/w11-model-layer.md decision 5). Pure.
import type { DataClass, GeminiTier, ProviderId } from './models';

/**
 * `ask`: only after the owner agreed to it. Nothing asks yet, because no task
 * carries such data, so `ask` is refused until the first one that does brings
 * its question with it (milestone 2).
 */
type Rule = 'yes' | 'ask' | 'never';

const RULES: Record<
  'gemini-free' | 'gemini-paid' | 'local',
  Record<DataClass, Rule>
> = {
  'gemini-free': { none: 'yes', merchant: 'ask', financial: 'never' },
  'gemini-paid': { none: 'yes', merchant: 'yes', financial: 'ask' },
  local: { none: 'yes', merchant: 'yes', financial: 'yes' },
};

export function mayReceive(
  provider: ProviderId,
  tier: GeminiTier,
  dataClass: DataClass,
): boolean {
  const rules =
    provider === 'local'
      ? RULES.local
      : tier === 'paid'
        ? RULES['gemini-paid']
        : RULES['gemini-free'];
  return rules[dataClass] === 'yes';
}
