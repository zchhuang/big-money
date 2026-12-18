import {
  getDefaultSidebarMenuItems,
  getSidebarMenuItemPath,
  isInMobileSettingsNav,
  keepUnofferedItems,
  moveSidebarMenuItem,
  parseSidebarMenuItems,
  parseSidebarStartPage,
  SIDEBAR_MENU_ITEM_IDS,
} from './sidebarMenu';
import type { SidebarMenuItem } from './sidebarMenu';

/** The pages as tabs, then the ones behind "…". */
function split(items: SidebarMenuItem[]) {
  const ids = (hidden: boolean) =>
    items.filter(item => item.hidden === hidden).map(({ id }) => id);
  return { tabs: ids(false), more: ids(true) };
}

function parse(saved: { id: string; hidden: boolean }[]) {
  return parseSidebarMenuItems(JSON.stringify(saved));
}

const oldDefault = [
  { id: 'wealth', hidden: false },
  { id: 'budget', hidden: false },
  { id: 'review', hidden: false },
  { id: 'reports', hidden: false },
  { id: 'schedules', hidden: false },
  { id: 'payees', hidden: true },
  { id: 'tags', hidden: true },
  { id: 'rules', hidden: true },
  { id: 'connections', hidden: true },
];

describe('parseSidebarMenuItems', () => {
  it.each([
    ['nothing is saved', undefined],
    ['the saved value is malformed', '{not json'],
  ])('returns the defaults when %s', (_when, raw) => {
    expect(parseSidebarMenuItems(raw)).toEqual(getDefaultSidebarMenuItems());
  });

  it('keeps the saved order and choices, for every page', () => {
    const saved = getDefaultSidebarMenuItems()
      .reverse()
      .map(item => ({ ...item, hidden: !item.hidden }));
    expect(parse(saved)).toEqual(saved);
  });

  it('adds a page the saved menu lacks at its default position', () => {
    const items = parse(
      getDefaultSidebarMenuItems().filter(({ id }) => id !== 'portfolio'),
    );
    expect(items).toEqual(getDefaultSidebarMenuItems());
  });

  it('keeps a saved Bank Sync entry as Connections, where it was', () => {
    const { tabs, more } = split(
      parse([
        { id: 'bank-sync', hidden: false },
        { id: 'budget', hidden: false },
      ]),
    );
    // A tab, as saved, though Connections is not one by default.
    expect(tabs.indexOf('connections')).toBe(tabs.indexOf('budget') - 1);
    expect(more).not.toContain('connections');
  });

  it('drops unknown and duplicate entries', () => {
    const items = parse([
      { id: 'payees', hidden: false },
      { id: 'unknown', hidden: false },
      { id: 'payees', hidden: true },
    ]);
    expect(items.filter(item => item.id === 'payees')).toEqual([
      { id: 'payees', hidden: false },
    ]);
    expect(items).toHaveLength(SIDEBAR_MENU_ITEM_IDS.length);
  });
});

describe('a menu saved before every page could be moved', () => {
  it('becomes the new default when nobody had changed it', () => {
    expect(parse(oldDefault)).toEqual(getDefaultSidebarMenuItems());
  });

  // Review is no longer a page of its own (it is the lane on Accounts), so a
  // saved menu loses it.
  it('keeps each choice, with the pages that had none after the tabs', () => {
    const saved = oldDefault.map(item =>
      item.id === 'payees' ? { ...item, hidden: false } : item,
    );
    const defaults = split(getDefaultSidebarMenuItems());
    const added = ['accounts', 'portfolio', 'alerts', 'settings'] as const;

    const { tabs, more } = split(parse(saved));
    expect(tabs).toEqual([
      'wealth',
      'budget',
      'reports',
      'schedules',
      'payees',
      ...added.filter(id => defaults.tabs.includes(id)),
    ]);
    expect(more).toEqual([
      'owed',
      'tags',
      'rules',
      'connections',
      ...added.filter(id => defaults.more.includes(id)),
    ]);
  });

  it('keeps a changed order even with the same pages as tabs', () => {
    const [wealth, budget, ...rest] = oldDefault;
    const { tabs } = split(parse([budget, wealth, ...rest]));
    expect(tabs.slice(0, 5)).toEqual([
      'budget',
      'wealth',
      'reports',
      'schedules',
      'accounts',
    ]);
  });
});

describe('parseSidebarStartPage', () => {
  const items = parseSidebarMenuItems(
    JSON.stringify([
      { id: 'reports', hidden: false },
      { id: 'budget', hidden: false },
      { id: 'schedules', hidden: true },
    ]),
  );

  it('returns the saved page whether or not it is in the sidebar', () => {
    expect(parseSidebarStartPage('budget', items)).toBe('budget');
    expect(parseSidebarStartPage('schedules', items)).toBe('schedules');
  });

  it('opens Wealth for anyone who never chose, wherever it is in the menu', () => {
    const moved = moveSidebarMenuItem(items, 'wealth', 'schedules', 'after');
    expect(moved[0].id).not.toBe('wealth');
    expect(parseSidebarStartPage(undefined, moved)).toBe('wealth');
    expect(parseSidebarStartPage('unknown', moved)).toBe('wealth');
  });

  it('opens Connections for a start page saved as Bank Sync', () => {
    expect(parseSidebarStartPage('bank-sync', items)).toBe('connections');
  });
});

describe('moveSidebarMenuItem', () => {
  const items = getDefaultSidebarMenuItems().filter(item =>
    ['budget', 'reports', 'schedules'].includes(item.id),
  );

  it('moves a page before the target', () => {
    expect(
      moveSidebarMenuItem(items, 'schedules', 'budget', 'before').map(
        item => item.id,
      ),
    ).toEqual(['schedules', 'budget', 'reports']);
  });

  it('moves a page after the target', () => {
    expect(
      moveSidebarMenuItem(items, 'budget', 'schedules', 'after').map(
        item => item.id,
      ),
    ).toEqual(['reports', 'schedules', 'budget']);
  });

  it('leaves the order alone for an unknown target', () => {
    expect(moveSidebarMenuItem(items, 'budget', 'unknown', 'after')).toBe(
      items,
    );
  });
});

describe('keepUnofferedItems', () => {
  const pick = (...ids: string[]) =>
    ids.map(id => {
      const item = getDefaultSidebarMenuItems().find(entry => entry.id === id);
      if (!item) throw new Error(`No menu item ${id}`);
      return item;
    });
  const ids = (items: { id: string }[]) => items.map(item => item.id);

  it.each([
    {
      place: 'first',
      saved: ['reports', 'wealth', 'budget'],
      expected: ['reports', 'budget', 'wealth'],
    },
    {
      place: 'after the page it followed',
      saved: ['wealth', 'reports', 'budget'],
      expected: ['budget', 'wealth', 'reports'],
    },
  ])('keeps a hidden page $place when the rest move', ({ saved, expected }) => {
    const changed = pick('budget', 'wealth');
    expect(ids(keepUnofferedItems(changed, pick(...saved)))).toEqual(expected);
  });

  it('adds nothing when every page is there, as after a reset', () => {
    const items = getDefaultSidebarMenuItems();
    expect(keepUnofferedItems(items, [...items].reverse())).toEqual(items);
  });
});

describe('isInMobileSettingsNav', () => {
  it('leaves tags out of the mobile settings menu', () => {
    expect(isInMobileSettingsNav('tags')).toBe(false);
    expect(isInMobileSettingsNav('payees')).toBe(true);
    expect(isInMobileSettingsNav('connections')).toBe(true);
  });
});

describe('getSidebarMenuItemPath', () => {
  it('uses a top-level path for pages in the sidebar', () => {
    expect(getSidebarMenuItemPath('payees', true)).toBe('/payees');
    expect(getSidebarMenuItemPath('budget', true)).toBe('/budget');
  });

  it('keeps settings sections under /settings when they are not in the sidebar', () => {
    expect(getSidebarMenuItemPath('payees', false)).toBe('/settings/payees');
  });

  it('gives pages of their own one path, tab or not', () => {
    expect(getSidebarMenuItemPath('schedules', false)).toBe('/schedules');
    expect(getSidebarMenuItemPath('settings', false)).toBe('/settings');
    expect(getSidebarMenuItemPath('alerts', true)).toBe('/inbox');
  });
});
