import type { SyncedPrefs } from '@actual-app/core/types/prefs';

import {
  getOfferedMenuItems,
  getSidebarMenuItemPath,
  keepUnofferedItems,
  parseSidebarMenuItems,
  parseSidebarStartPage,
} from '#components/sidebar/sidebarMenu';
import type {
  SidebarMenuItem,
  SidebarMenuItemId,
} from '#components/sidebar/sidebarMenu';
import { useSyncedPref } from '#hooks/useSyncedPref';
import { mergeSyncedPrefs, saveSyncedPrefs } from '#prefs/prefsSlice';
import { useDispatch } from '#redux';

export function useSidebarMenu() {
  const dispatch = useDispatch();
  const [itemsPref] = useSyncedPref('sidebar-menu-items');
  const [startPagePref] = useSyncedPref('sidebar-start-page');

  const savedItems = parseSidebarMenuItems(itemsPref);
  const items = getOfferedMenuItems(savedItems);
  const sidebarItems = items.filter(item => !item.hidden);
  const settingsItems = items.filter(item => item.hidden);

  const startPage = parseSidebarStartPage(startPagePref, items);
  const startPath = getSidebarMenuItemPath(
    startPage,
    sidebarItems.some(item => item.id === startPage),
  );

  const savePrefs = (prefs: Partial<SyncedPrefs>) => {
    dispatch(mergeSyncedPrefs(prefs));
    void dispatch(saveSyncedPrefs({ prefs }));
  };

  const saveItems = (newItems: SidebarMenuItem[]) => {
    savePrefs({
      'sidebar-menu-items': JSON.stringify(
        keepUnofferedItems(newItems, savedItems),
      ),
    });
  };

  const saveStartPage = (newStartPage: SidebarMenuItemId) => {
    savePrefs({ 'sidebar-start-page': newStartPage });
  };

  return {
    items,
    sidebarItems,
    settingsItems,
    startPage,
    startPath,
    saveItems,
    saveStartPage,
  };
}
