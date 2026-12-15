import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import type { SidebarMenuItem } from '#components/sidebar/sidebarMenu';

import { getNavigationModel } from './navigationModel';

const t = ((key: string) => key) as unknown as TFunction;
const titles = {
  wealth: 'Wealth',
  budget: 'Budget',
  review: 'Review',
  reports: 'Reports',
  schedules: 'Schedules',
  payees: 'Payees',
  tags: 'Tags',
  rules: 'Rules',
  connections: 'Connections',
};

const availableItems: SidebarMenuItem[] = [
  { id: 'wealth', hidden: false },
  { id: 'budget', hidden: false },
  { id: 'review', hidden: false },
  { id: 'reports', hidden: false },
  { id: 'schedules', hidden: false },
  { id: 'payees', hidden: true },
  { id: 'rules', hidden: true },
];
const sidebarItems = availableItems.filter(item => !item.hidden);

describe('getNavigationModel', () => {
  const model = getNavigationModel({
    availableItems,
    sidebarItems,
    titles,
    t,
  });

  it('puts the menu items, Accounts, Portfolio and Settings in the desktop top bar', () => {
    expect(model.desktop.map(link => link.path)).toEqual([
      '/wealth',
      '/budget',
      '/review',
      '/reports',
      '/schedules',
      '/accounts',
      '/portfolio',
      '/inbox',
      '/settings',
    ]);
  });

  it('lists on the phone More page every page the tab bar does not reach', () => {
    const tabPaths = model.phoneTabs.map(link => link.path);
    expect(tabPaths).toEqual(['/wealth', '/budget', '/review', '/more']);
    const morePaths = model.phoneMore.map(link => link.path);

    expect(morePaths).toEqual([
      '/accounts',
      '/transactions/new',
      '/reports',
      '/schedules',
      '/settings/payees',
      '/settings/rules',
      '/portfolio',
      '/inbox',
      '/settings',
      '/notifications',
    ]);
    expect(morePaths.filter(path => tabPaths.includes(path))).toEqual([]);
    // Every desktop destination is reachable on a phone.
    for (const { path } of model.desktop) {
      expect([...tabPaths, ...morePaths]).toContain(path);
    }
  });
});
