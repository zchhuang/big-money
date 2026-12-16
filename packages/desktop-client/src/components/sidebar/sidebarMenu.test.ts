import {
  getDefaultSidebarMenuItems,
  getSidebarMenuItemPath,
  isInMobileSettingsNav,
  keepUnofferedItems,
  moveSidebarMenuItem,
  parseSidebarMenuItems,
  parseSidebarStartPage,
} from './sidebarMenu';

describe('parseSidebarMenuItems', () => {
  it('returns the defaults when nothing is saved', () => {
    expect(parseSidebarMenuItems(undefined)).toEqual([
      { id: 'wealth', hidden: false },
      { id: 'budget', hidden: false },
      { id: 'review', hidden: false },
      { id: 'reports', hidden: false },
      { id: 'schedules', hidden: false },
      { id: 'payees', hidden: true },
      { id: 'tags', hidden: true },
      { id: 'rules', hidden: true },
      { id: 'connections', hidden: true },
    ]);
  });

  it('returns the defaults for a malformed value', () => {
    expect(parseSidebarMenuItems('{not json')).toEqual(
      getDefaultSidebarMenuItems(),
    );
  });

  it('keeps the saved order and visibility', () => {
    const saved = [
      { id: 'wealth', hidden: false },
      { id: 'payees', hidden: false },
      { id: 'budget', hidden: false },
      { id: 'reports', hidden: false },
      { id: 'review', hidden: false },
      { id: 'schedules', hidden: true },
      { id: 'tags', hidden: true },
      { id: 'rules', hidden: false },
      { id: 'connections', hidden: true },
    ];

    expect(parseSidebarMenuItems(JSON.stringify(saved))).toEqual(saved);
  });

  it('keeps a saved Bank Sync entry as Connections, where it was', () => {
    const saved = [
      { id: 'bank-sync', hidden: false },
      { id: 'budget', hidden: false },
    ];

    const items = parseSidebarMenuItems(JSON.stringify(saved));
    // Shown, as saved, though Connections is hidden by default.
    expect(items.filter(item => item.id === 'connections')).toEqual([
      { id: 'connections', hidden: false },
    ]);
    expect(items.map(item => item.id)).not.toContain('bank-sync');
  });

  it('drops unknown and duplicate entries', () => {
    const items = parseSidebarMenuItems(
      JSON.stringify([
        { id: 'reports', hidden: false },
        { id: 'unknown', hidden: false },
        { id: 'reports', hidden: true },
        null,
      ]),
    );

    expect(items.filter(item => item.id === 'reports')).toEqual([
      { id: 'reports', hidden: false },
    ]);
    expect(items).toHaveLength(9);
  });

  it('inserts missing pages at their default position', () => {
    const items = parseSidebarMenuItems(
      JSON.stringify([
        { id: 'schedules', hidden: false },
        { id: 'budget', hidden: false },
      ]),
    );

    expect(items.map(item => item.id)).toEqual([
      'wealth',
      'review',
      'reports',
      'schedules',
      'budget',
      'payees',
      'tags',
      'rules',
      'connections',
    ]);
    expect(items.find(item => item.id === 'reports')?.hidden).toBe(false);
    expect(items.find(item => item.id === 'payees')?.hidden).toBe(true);
  });

  it('always keeps wealth, budget, review and reports in the sidebar', () => {
    const items = parseSidebarMenuItems(
      JSON.stringify(
        getDefaultSidebarMenuItems().map(item => ({ ...item, hidden: true })),
      ),
    );

    expect(items.filter(item => !item.hidden)).toEqual([
      { id: 'wealth', hidden: false },
      { id: 'budget', hidden: false },
      { id: 'review', hidden: false },
      { id: 'reports', hidden: false },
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
  it('leaves schedules and tags out of the mobile settings menu', () => {
    expect(isInMobileSettingsNav('schedules')).toBe(false);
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
    expect(getSidebarMenuItemPath('schedules', false)).toBe(
      '/settings/schedules',
    );
  });
});
