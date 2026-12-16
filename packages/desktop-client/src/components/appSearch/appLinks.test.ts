import { describe, expect, it } from 'vitest';

import { parseAppLink } from './appLinks';

const pages = [
  { id: 'wealth', path: '/wealth' },
  { id: 'alerts', path: '/inbox' },
  { id: 'payees', path: '/settings/payees' },
];
const open = (link: string) => parseAppLink(link, pages);

describe('parseAppLink', () => {
  it('opens a page by its name in the app', () => {
    expect(open('bigmoney://wealth')).toEqual({
      kind: 'page',
      path: '/wealth',
    });
    expect(open('bigmoney://Alerts/')).toEqual({
      kind: 'page',
      path: '/inbox',
    });
    expect(open('bigmoney://payees')).toEqual({
      kind: 'page',
      path: '/settings/payees',
    });
  });

  it('opens a setting', () => {
    expect(open('bigmoney://settings/server-backups')).toEqual({
      kind: 'page',
      path: '/settings/general#server-backups',
    });
    expect(open('bigmoney://settings/categories')).toEqual({
      kind: 'page',
      path: '/settings/categories',
    });
    expect(open('bigmoney://settings/advanced')).toEqual({
      kind: 'page',
      path: '/settings/advanced',
    });
  });

  it('opens an account', () => {
    const id = '729cb492-4eab-468b-9522-75d455cded22';
    expect(open(`bigmoney://accounts/${id}`)).toEqual({
      kind: 'page',
      path: `/accounts/${id}`,
    });
  });

  it('opens search with the words filled in', () => {
    expect(open('bigmoney://search?q=net%20worth')).toEqual({
      kind: 'search',
      text: 'net worth',
    });
    expect(open('bigmoney://search')).toEqual({ kind: 'search', text: '' });
  });

  it('ignores anything else', () => {
    for (const link of [
      'bigmoney://reports',
      'bigmoney://gocardless/link',
      'bigmoney://wealth/made-of/x',
      'bigmoney://settings/constructor',
      'bigmoney://accounts/..%2F..',
      'https://wealth',
      'wealth',
      '',
    ]) {
      expect(open(link), link).toBeNull();
    }
  });
});
