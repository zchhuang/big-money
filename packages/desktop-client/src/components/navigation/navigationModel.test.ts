import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import type { SidebarMenuItem } from '#components/sidebar/sidebarMenu';

import { findCurrentLink, getNavigationModel } from './navigationModel';

const t = ((key: string) => key) as unknown as TFunction;
const titles = {
  wealth: 'Wealth',
  budget: 'Budget',
  accounts: 'Accounts',
  portfolio: 'Portfolio',
  review: 'Review',
  reports: 'Reports',
  schedules: 'Schedules',
  owed: 'Owed to me',
  alerts: 'Alerts',
  payees: 'Payees',
  tags: 'Tags',
  rules: 'Rules',
  connections: 'Connections',
  settings: 'Settings',
};

const sidebarItems: SidebarMenuItem[] = [
  { id: 'wealth', hidden: false },
  { id: 'rules', hidden: false },
  { id: 'accounts', hidden: false },
];
const moreItems: SidebarMenuItem[] = [
  { id: 'budget', hidden: true },
  { id: 'schedules', hidden: true },
  { id: 'payees', hidden: true },
  { id: 'settings', hidden: true },
];

describe('getNavigationModel', () => {
  const model = getNavigationModel({ sidebarItems, moreItems, titles, t });
  const paths = (links: { path: string }[]) => links.map(({ path }) => path);

  it('puts chosen pages on the bar and the rest behind "…"', () => {
    expect(paths(model.desktopTabs)).toEqual([
      '/wealth',
      '/rules',
      '/accounts',
    ]);
    expect(paths(model.desktopMore)).toEqual([
      '/budget',
      '/schedules',
      '/settings/payees',
      '/settings',
    ]);
  });

  it('lists on the phone More page, in the same order, what has no tab', () => {
    expect(paths(model.phoneTabs)).toEqual([
      '/wealth',
      '/budget',
      '/review',
      '/more',
    ]);
    expect(paths(model.phoneMore)).toEqual([
      '/transactions/new',
      '/rules',
      '/accounts',
      '/schedules',
      '/settings/payees',
      '/settings',
      '/notifications',
    ]);
  });
});

describe('findCurrentLink', () => {
  const links = [
    { path: '/settings', label: 'Settings' },
    { path: '/settings/payees', label: 'Payees' },
    { path: '/accounts', label: 'Accounts' },
  ];

  it.each([
    ['/settings/payees', 'Payees'],
    ['/settings/general', 'Settings'],
    ['/accounts/one', 'Accounts'],
    ['/accounts-old', undefined],
    ['/notifications', undefined],
  ])('finds the page for %s', (pathname, label) => {
    expect(findCurrentLink(links, pathname)?.label).toBe(label);
  });
});
