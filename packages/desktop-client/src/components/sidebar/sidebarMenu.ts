import { areReportsShown } from '#components/reports/areReportsShown';

export const SIDEBAR_MENU_ITEM_IDS = [
  'wealth',
  'budget',
  'review',
  'reports',
  'schedules',
  'payees',
  'tags',
  'rules',
  'connections',
] as const;

export type SidebarMenuItemId = (typeof SIDEBAR_MENU_ITEM_IDS)[number];

export type SidebarMenuItem = {
  id: SidebarMenuItemId;
  hidden: boolean;
};

const SETTINGS_SECTION_IDS = [
  'schedules',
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

export function isSidebarMenuItemLocked(id: SidebarMenuItemId): boolean {
  return !isSettingsSection(id);
}

export function isSettingsSectionOnMobile(id: SettingsSectionId): boolean {
  return id !== 'schedules';
}

export function isInMobileSettingsNav(id: SettingsSectionId): boolean {
  return isSettingsSectionOnMobile(id) && id !== 'tags';
}

function isHiddenByDefault(id: SidebarMenuItemId): boolean {
  return isSettingsSection(id) && id !== 'schedules';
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
    hidden: isHiddenByDefault(id),
  }));
}

export function getSidebarMenuItemPath(
  id: SidebarMenuItemId,
  isInSidebar: boolean,
): string {
  return isSettingsSection(id) && !isInSidebar ? `/settings/${id}` : `/${id}`;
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
              hidden:
                'hidden' in entry &&
                entry.hidden === true &&
                !isSidebarMenuItemLocked(id),
            });
          }
        }
      }
    } catch {
      saved = [];
    }
  }

  for (const [defaultIdx, item] of getDefaultSidebarMenuItems().entries()) {
    if (saved.some(savedItem => savedItem.id === item.id)) {
      continue;
    }
    const insertAt = saved.findIndex(
      savedItem => SIDEBAR_MENU_ITEM_IDS.indexOf(savedItem.id) > defaultIdx,
    );
    if (insertAt === -1) {
      saved.push(item);
    } else {
      saved.splice(insertAt, 0, item);
    }
  }

  return saved;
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
