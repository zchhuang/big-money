const SETTINGS_PAGE_BY_ANCHOR = {
  about: 'general',
  themes: 'general',
  navigation: 'general',
  formatting: 'general',
  language: 'general',
  'budget-type': 'general',
  'budget-alerts': 'general',
  'bill-alerts': 'general',
  'held-alerts': 'general',
  'phone-notifications': 'general',
  'ai-suggestions': 'general',
  'ai-all-names': 'general',
  'ai-automatic': 'general',
  'market-data': 'general',
  'assistant-access': 'general',
  authentication: 'general',
  encryption: 'general',
  'server-backups': 'general',
  backups: 'general',
  export: 'general',
  'budget-file': 'advanced',
  'budget-cache': 'advanced',
  'reset-sync': 'advanced',
  'repair-transactions': 'advanced',
  'standard-categories': 'categories',
  experimental: 'experimental',
} as const;

/** A setting that a link can open: the page scrolls to it and marks it. */
export type SettingsAnchor = keyof typeof SETTINGS_PAGE_BY_ANCHOR;

export function isSettingsAnchor(value: string): value is SettingsAnchor {
  return Object.hasOwn(SETTINGS_PAGE_BY_ANCHOR, value);
}

export function settingPath(anchor: SettingsAnchor) {
  return `/settings/${SETTINGS_PAGE_BY_ANCHOR[anchor]}#${anchor}`;
}

export function settingElementId(anchor: SettingsAnchor) {
  return `setting-${anchor}`;
}
