import { areReportsShown } from '#components/reports/areReportsShown';

export const SIDEBAR_MENU_ITEM_IDS = [
  'wealth',
  'budget',
  'accounts',
  'portfolio',
  'review',
  'reports',
  'schedules',
  'owed',
  'alerts',
  'payees',
  'tags',
  'rules',
  'connections',
  'settings',
] as const;

export type SidebarMenuItemId = (typeof SIDEBAR_MENU_ITEM_IDS)[number];

/**
 * The desktop tabs for anyone who has not changed their menu; every other
 * page waits in the "…" menu after them. Add or remove an id to change it.
 */
const DEFAULT_TABS: readonly SidebarMenuItemId[] = [
  'wealth',
  'budget',
  'accounts',
  'portfolio',
  'review',
];

export type SidebarMenuItem = {
  id: SidebarMenuItemId;
  hidden: boolean;
};

const SETTINGS_SECTION_IDS = [
  'payees',
  'tags',
  'rules',
  'connections',
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export function isSettingsSection(
  id: SidebarMenuItemId,
): id is SettingsSectionId {
  return SETTINGS_SECTION_IDS.some(sectionId => sectionId === id);
}

export function isInMobileSettingsNav(id: SettingsSectionId): boolean {
  return id !== 'tags';
}

function isKnownItemId(id: unknown): id is SidebarMenuItemId {
  return SIDEBAR_MENU_ITEM_IDS.some(itemId => itemId === id);
}

/** Ids saved before an item was renamed: Bank Sync became Connections. */
const RENAMED_ITEM_IDS: Record<string, SidebarMenuItemId> = {
  'bank-sync': 'connections',
};

function currentItemId(id: unknown): unknown {
  return typeof id === 'string' ? (RENAMED_ITEM_IDS[id] ?? id) : id;
}

export function getDefaultSidebarMenuItems(): SidebarMenuItem[] {
  return SIDEBAR_MENU_ITEM_IDS.map(id => ({
    id,
    hidden: !DEFAULT_TABS.includes(id),
  }));
}

export function getSidebarMenuItemPath(
  id: SidebarMenuItemId,
  isInSidebar: boolean,
): string {
  // The server's own routes are `/alerts`.
  if (id === 'alerts') return '/inbox';
  return isSettingsSection(id) && !isInSidebar ? `/settings/${id}` : `/${id}`;
}

// Before 2026-12-15 the bar ended in Accounts, Portfolio, Alerts and Settings,
// which no menu setting could move, and these were its other pages.
const PAGES_ADDED_TO_MENU: readonly SidebarMenuItemId[] = [
  'accounts',
  'portfolio',
  'alerts',
  'settings',
];
const OLD_DEFAULT_TABS: readonly SidebarMenuItemId[] = [
  'wealth',
  'budget',
  'review',
  'reports',
  'schedules',
];

function getOldDefaultMenuItems(): SidebarMenuItem[] {
  return SIDEBAR_MENU_ITEM_IDS.filter(
    id => !PAGES_ADDED_TO_MENU.includes(id),
  ).map(id => ({ id, hidden: !OLD_DEFAULT_TABS.includes(id) }));
}

/** Puts pages the saved menu lacks where the defaults have them. */
function addMissingItems(
  saved: readonly SidebarMenuItem[],
  defaults: readonly SidebarMenuItem[],
): SidebarMenuItem[] {
  const result = [...saved];
  for (const item of defaults) {
    if (result.some(({ id }) => id === item.id)) continue;
    const position = SIDEBAR_MENU_ITEM_IDS.indexOf(item.id);
    const insertAt = result.findIndex(
      ({ id }) => SIDEBAR_MENU_ITEM_IDS.indexOf(id) > position,
    );
    result.splice(insertAt === -1 ? result.length : insertAt, 0, item);
  }
  return result;
}

/**
 * A menu saved before every page could be moved. One nobody changed becomes
 * today's default. Otherwise each page stays as chosen, and the four that had
 * no choice follow today's default, after the tabs, where they were.
 */
function upgradeSavedMenu(saved: SidebarMenuItem[]): SidebarMenuItem[] {
  const oldDefault = getOldDefaultMenuItems();
  const items = addMissingItems(saved, oldDefault);
  const isUnchanged = items.every(
    ({ id, hidden }, index) =>
      id === oldDefault[index].id && hidden === oldDefault[index].hidden,
  );
  const defaults = getDefaultSidebarMenuItems();
  if (isUnchanged) return defaults;

  const added = defaults.filter(({ id }) => PAGES_ADDED_TO_MENU.includes(id));
  const end = items.map(({ hidden }) => hidden).lastIndexOf(false) + 1;
  return [
    ...items.slice(0, end),
    ...added.filter(({ hidden }) => !hidden),
    ...items.slice(end),
    ...added.filter(({ hidden }) => hidden),
  ];
}

export function parseSidebarMenuItems(
  raw: string | undefined,
): SidebarMenuItem[] {
  let saved: SidebarMenuItem[] = [];

  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (!entry || typeof entry !== 'object' || !('id' in entry)) {
            continue;
          }
          const id = currentItemId(entry.id);
          if (isKnownItemId(id) && !saved.some(item => item.id === id)) {
            saved.push({
              id,
              hidden: 'hidden' in entry && entry.hidden === true,
            });
          }
        }
      }
    } catch {
      saved = [];
    }
  }

  if (saved.length === 0) return getDefaultSidebarMenuItems();
  return saved.some(({ id }) => PAGES_ADDED_TO_MENU.includes(id))
    ? addMissingItems(saved, getDefaultSidebarMenuItems())
    : upgradeSavedMenu(saved);
}

/** The saved items the app offers; Reports may be hidden. */
export function getOfferedMenuItems(
  items: SidebarMenuItem[],
): SidebarMenuItem[] {
  return items.filter(item => item.id !== 'reports' || areReportsShown);
}

/**
 * What to save after a change to the offered items: the ones left out stay
 * behind the item they followed, so they come back where they were.
 */
export function keepUnofferedItems(
  changed: SidebarMenuItem[],
  saved: SidebarMenuItem[],
): SidebarMenuItem[] {
  const result = [...changed];
  for (const [index, item] of saved.entries()) {
    if (result.some(({ id }) => id === item.id)) continue;
    const previousId = saved[index - 1]?.id;
    result.splice(result.findIndex(({ id }) => id === previousId) + 1, 0, item);
  }
  return result;
}

export function parseSidebarStartPage(
  raw: string | undefined,
  items: SidebarMenuItem[],
): SidebarMenuItemId {
  // Wealth is home (owner's decision, 2026-12-15). Someone who chose another
  // start page keeps it.
  return items.find(item => item.id === currentItemId(raw))?.id ?? 'wealth';
}

export function moveSidebarMenuItem(
  items: SidebarMenuItem[],
  movedId: string,
  targetId: string,
  dropPosition: 'before' | 'after' | 'on',
): SidebarMenuItem[] {
  const moved = items.find(item => item.id === movedId);
  if (!moved || movedId === targetId) {
    return items;
  }

  const remaining = items.filter(item => item.id !== movedId);
  const targetIdx = remaining.findIndex(item => item.id === targetId);
  if (targetIdx === -1) {
    return items;
  }

  const insertAt = dropPosition === 'after' ? targetIdx + 1 : targetIdx;
  return [...remaining.slice(0, insertAt), moved, ...remaining.slice(insertAt)];
}
