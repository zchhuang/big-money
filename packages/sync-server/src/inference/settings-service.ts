// The model layer's settings: validation, and who may set what.
import { readLocalAddress } from './local-address';
import { GEMINI_TIERS, PROVIDERS } from './models';
import type { InferenceSettings, InferenceSettingsView } from './models';
import { pacificDay } from './pacific-day';
import { isRecord } from './providers/json';
import type { InferenceRepository } from './repository';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_DAILY_CAP = 100;
export const MAX_DAILY_CAP = 10_000;

const GEMINI_MODEL = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const LOCAL_MODEL = /^[A-Za-z0-9][\w./:@-]{0,199}$/;
/** Ollama's tags for models it runs in its own cloud, not on this server. */
const CLOUD_TAG = /:[^/]*\bcloud\b/i;
/** Printable ASCII with no spaces: safe as a header value. */
const KEY = /^[\x21-\x7e]{10,500}$/;

/** Every reason a change is refused; the app words each. */
export const SETTINGS_REFUSALS = [
  'invalid-inference-settings',
  'invalid-gemini-key',
  'invalid-model',
  'cloud-model',
  'invalid-daily-cap',
  'invalid-local-address',
  'local-address-not-private',
  'local-address-owner-only',
] as const;
type Refusal = (typeof SETTINGS_REFUSALS)[number];

/** Whether `error` is a refused change, rather than a failure. */
export function isSettingsRefusal(error: unknown): error is Error {
  return (
    error instanceof Error &&
    SETTINGS_REFUSALS.some(reason => reason === error.message)
  );
}

function fail(reason: Refusal): never {
  throw new Error(reason);
}

/** Off, on Gemini, and free until the owner says otherwise. */
const DEFAULTS: InferenceSettings = {
  enabled: false,
  provider: 'gemini',
  geminiTier: 'free',
  geminiModel: DEFAULT_GEMINI_MODEL,
  localAddress: null,
  localModel: null,
  dailyCap: DEFAULT_DAILY_CAP,
  freeMerchantConsent: false,
  sendAllNames: false,
};

export function readInferenceSettings(
  repository: Pick<InferenceRepository, 'settings'>,
): InferenceSettings {
  return repository.settings() ?? DEFAULTS;
}

/** Changing any of these can change who reads what is sent. */
const ASKS_AGAIN = ['provider', 'geminiTier', 'geminiKey'] as const;
/** A change to any of these can mend what a provider refused. */
const RETRIES_AT_ONCE = [
  ...ASKS_AGAIN,
  'geminiModel',
  'localAddress',
  'localModel',
] as const;

function isChanged(raw: unknown, field: string) {
  return isRecord(raw) && raw[field] !== undefined;
}

const FIELDS = new Set([...Object.keys(DEFAULTS), 'geminiKey']);

export function createInferenceSettingsService(
  repository: InferenceRepository,
  now: () => number,
) {
  function view(): InferenceSettingsView {
    return {
      ...readInferenceSettings(repository),
      hasGeminiKey: repository.hasGeminiKey(),
      canUseLocal: repository.isServerOwners(),
      usage: repository.usage(pacificDay(now())),
    };
  }

  function readChange(raw: unknown): {
    settings: Partial<InferenceSettings>;
    geminiKey: string | null | undefined;
  } {
    if (!isRecord(raw) || Object.keys(raw).some(key => !FIELDS.has(key))) {
      fail('invalid-inference-settings');
    }
    const settings: Partial<InferenceSettings> = {};
    if (raw.enabled !== undefined) {
      if (typeof raw.enabled !== 'boolean') fail('invalid-inference-settings');
      settings.enabled = raw.enabled;
    }
    if (raw.provider !== undefined) {
      settings.provider =
        PROVIDERS.find(provider => provider === raw.provider) ??
        fail('invalid-inference-settings');
    }
    if (raw.geminiTier !== undefined) {
      settings.geminiTier =
        GEMINI_TIERS.find(tier => tier === raw.geminiTier) ??
        fail('invalid-inference-settings');
    }
    if (raw.geminiModel !== undefined) {
      settings.geminiModel = readModel(raw.geminiModel, GEMINI_MODEL);
    }
    if (raw.localModel !== undefined) {
      settings.localModel = readModel(raw.localModel, LOCAL_MODEL);
      if (CLOUD_TAG.test(settings.localModel)) fail('cloud-model');
    }
    if (raw.dailyCap !== undefined) {
      if (
        typeof raw.dailyCap !== 'number' ||
        !Number.isInteger(raw.dailyCap) ||
        raw.dailyCap < 1 ||
        raw.dailyCap > MAX_DAILY_CAP
      ) {
        fail('invalid-daily-cap');
      }
      settings.dailyCap = raw.dailyCap;
    }
    for (const consent of ['freeMerchantConsent', 'sendAllNames'] as const) {
      const isAgreed = raw[consent];
      if (isAgreed === undefined) continue;
      // Agreed to on its own, about what is saved: never beside a change to
      // who would read it.
      if (
        typeof isAgreed !== 'boolean' ||
        (isAgreed && ASKS_AGAIN.some(field => raw[field] !== undefined))
      ) {
        fail('invalid-inference-settings');
      }
      settings[consent] = isAgreed;
    }
    if (raw.localAddress !== undefined) {
      const address = readLocalAddress(raw.localAddress);
      if ('refused' in address) fail(address.refused);
      settings.localAddress = address.origin;
    }
    // The server would send requests to this address and report what came of
    // them, so only the person who runs the server may name one.
    if (
      (settings.localAddress !== undefined || settings.provider === 'local') &&
      !repository.isServerOwners()
    ) {
      fail('local-address-owner-only');
    }
    let geminiKey: string | null | undefined;
    if (raw.geminiKey === null) {
      geminiKey = null;
    } else if (raw.geminiKey !== undefined) {
      if (typeof raw.geminiKey !== 'string') fail('invalid-gemini-key');
      geminiKey = raw.geminiKey.trim();
      if (!KEY.test(geminiKey)) fail('invalid-gemini-key');
    }
    return { settings, geminiKey };
  }

  return {
    read: view,

    /**
     * Applies a change, all of it or none. Throws an error whose message is
     * one of `SETTINGS_REFUSALS` when any part is refused.
     */
    change(raw: unknown): InferenceSettingsView {
      const { settings, geminiKey } = readChange(raw);
      return repository.transaction(() => {
        const previous = readInferenceSettings(repository);
        const next = { ...previous, ...settings };
        if (geminiKey !== undefined) {
          repository.saveGeminiKey(geminiKey);
          // Another key can be another project: free until told otherwise.
          next.geminiTier = settings.geminiTier ?? 'free';
        }
        if (
          geminiKey !== undefined ||
          next.provider !== previous.provider ||
          next.geminiTier !== previous.geminiTier
        ) {
          next.freeMerchantConsent = false;
          next.sendAllNames = false;
        }
        // All names is business names and more: not without the first, and
        // not back by itself when the first is given again.
        if (
          next.provider === 'gemini' &&
          next.geminiTier === 'free' &&
          !next.freeMerchantConsent
        ) {
          if (settings.sendAllNames) fail('invalid-inference-settings');
          next.sendAllNames = false;
        }
        // What failed was the setup before this one.
        if (RETRIES_AT_ONCE.some(field => isChanged(raw, field))) {
          repository.clearPauses();
        }
        repository.saveSettings(next, now());
        return view();
      });
    },
  };
}

function readModel(raw: unknown, pattern: RegExp): string {
  const model = typeof raw === 'string' ? raw.trim() : '';
  if (!pattern.test(model)) fail('invalid-model');
  return model;
}

export type InferenceSettingsService = ReturnType<
  typeof createInferenceSettingsService
>;
