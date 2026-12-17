import type { CategoryGroupEntity } from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { CategoryManager } from './CategoryManager';

// The real list and mutations; the fake backend keeps what it is told, as the
// budget's engine would. The engine itself is covered by the e2e test.
const setHandlers = installFakeBackend();

type Category = { id: string; name: string; group: string; hidden?: boolean };
type Group = Omit<CategoryGroupEntity, 'categories'>;

let groups: Group[];
let categories: Category[];
/** The categories that have transactions or money. */
let used: string[];

beforeEach(() => {
  groups = [
    { id: 'food', name: 'Food' },
    { id: 'home', name: 'Home' },
    { id: 'income', name: 'Income', is_income: true },
  ];
  categories = [
    { id: 'coffee', name: 'Coffee', group: 'food' },
    { id: 'dining', name: 'Dining', group: 'food' },
    { id: 'rent', name: 'Rent', group: 'home' },
    { id: 'coffee-at-home', name: 'COFFEE', group: 'home' },
    { id: 'salary', name: 'Salary', group: 'income' },
  ];
  used = [];
  setHandlers({
    'get-categories': () => ({
      grouped: groups.map(group => ({
        ...group,
        categories: categories.filter(c => c.group === group.id),
      })),
      list: categories,
    }),
    'category-create': args => {
      const { name, groupId } = args as { name: string; groupId: string };
      categories = [{ id: `new-${name}`, name, group: groupId }, ...categories];
      return `new-${name}`;
    },
    'category-update': args => {
      const { id, name, hidden } = args as Category;
      categories = categories.map(c =>
        c.id === id ? { ...c, name, hidden } : c,
      );
    },
    'category-move': args => {
      const { id, groupId } = args as { id: string; groupId: string };
      categories = categories.map(c =>
        c.id === id ? { ...c, group: groupId } : c,
      );
    },
    'must-category-transfer': args => used.includes((args as Category).id),
    'category-delete': args => {
      categories = categories.filter(c => c.id !== (args as Category).id);
    },
    'category-group-create': args => {
      const { name } = args as Group;
      groups = [...groups, { id: `new-${name}`, name }];
      return `new-${name}`;
    },
    'category-group-update': args => {
      const changed = args as Group;
      groups = groups.map(g => (g.id === changed.id ? changed : g));
    },
    'category-group-delete': args => {
      groups = groups.filter(g => g.id !== (args as Group).id);
    },
  });
});

async function open() {
  const store = createTestAppStore();
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <CategoryManager />
    </TestProviders>,
  );
  await screen.findByRole('group', { name: 'Food' });
  return { user: userEvent.setup(), store };
}

const namesIn = (group: string) =>
  within(screen.getByRole('list', { name: `Categories in ${group}` }))
    .queryAllByRole('listitem')
    .map(item => item.getAttribute('aria-label'));

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  of: string,
  ...items: string[]
) {
  await user.click(screen.getByRole('button', { name: `More for ${of}` }));
  for (const item of items) {
    await user.click(await screen.findByRole('button', { name: item }));
  }
}

describe('CategoryManager', () => {
  it('renames in place, and not to a name its group has', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Rename Dining' }));
    const field = screen.getByRole('textbox', { name: 'New name for Dining' });
    await user.clear(field);
    await user.type(field, 'coffee{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Food already has a category with this name.',
    );
    expect(namesIn('Food')).toContain('Coffee');

    await user.clear(field);
    await user.type(field, ' Eating out {Enter}');
    await waitFor(() =>
      expect(namesIn('Food')).toEqual(['Coffee', 'Eating out']),
    );
    expect(
      screen.getByRole('button', { name: 'Rename Eating out' }),
    ).toHaveFocus();
  });

  it('saves a name when the field is left, and not after Escape', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Rename Dining' }));
    await user.type(screen.getByRole('textbox'), ' out');
    await user.keyboard('{Escape}');
    expect(namesIn('Food')).toEqual(['Coffee', 'Dining']);

    await user.click(screen.getByRole('button', { name: 'Rename Dining' }));
    await user.type(screen.getByRole('textbox'), ' out');
    await user.click(screen.getByText('Your categories'));
    await waitFor(() =>
      expect(namesIn('Food')).toEqual(['Coffee', 'Dining out']),
    );
  });

  it('adds a category to the group its name suggests', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Category name' }),
      'Home insurance{Enter}',
    );
    await waitFor(() => expect(namesIn('Home')).toContain('Home insurance'));
    expect(categories[0]).toMatchObject({ group: 'home' });
  });

  it('adds a group, then categories into it one after another', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Add group' }));
    await user.type(
      screen.getByRole('textbox', { name: 'New group name' }),
      'food{Enter}',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You already have a group with this name.',
    );
    const field = screen.getByRole('textbox', { name: 'New group name' });
    await user.clear(field);
    await user.type(field, 'Pets{Enter}');
    const first = await screen.findByRole('textbox', {
      name: 'New category in Pets',
    });
    await user.type(first, 'Vet{Enter}');
    await waitFor(() => expect(namesIn('Pets')).toEqual(['Vet']));
    expect(first).toHaveValue('');
    await user.type(first, 'Toys{Enter}');
    await waitFor(() => expect(namesIn('Pets')).toEqual(['Toys', 'Vet']));
  });

  it('moves a category only among groups of its kind', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'More for Dining' }));
    await user.click(
      await screen.findByRole('button', { name: 'Move to group…' }),
    );
    expect(screen.queryByRole('button', { name: 'Income' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Home' }));
    await waitFor(() => expect(namesIn('Home')).toContain('Dining'));
    expect(namesIn('Food')).toEqual(['Coffee']);
  });

  it('does not say a category moved when the other group has its name', async () => {
    const { user, store } = await open();
    await choose(user, 'Coffee', 'Move to group…', 'Home');
    await waitFor(() =>
      expect(
        store.getState().notifications.notifications.map(n => n.message),
      ).toEqual([
        'Category "Coffee" already exists in group (it may be hidden)',
      ]),
    );
    expect(namesIn('Food')).toContain('Coffee');
  });

  it('hides a category and shows it again', async () => {
    const { user } = await open();
    await choose(user, 'Coffee', 'Hide');
    const row = screen.getByRole('listitem', { name: 'Coffee' });
    expect(await within(row).findByText('Hidden')).toBeVisible();
    await choose(user, 'Coffee', 'Show');
    await waitFor(() => expect(within(row).queryByText('Hidden')).toBeNull());
  });

  it('asks where things go only when the category has any', async () => {
    used = ['rent'];
    const { user, store } = await open();
    await choose(user, 'Dining', 'Delete');
    await waitFor(() => expect(namesIn('Food')).toEqual(['Coffee']));
    expect(store.getState().modals.modalStack).toEqual([]);
    expect(store.getState().notifications.notifications[0]).toMatchObject({
      message: 'Category deleted.',
      button: { title: 'Undo' },
    });

    await choose(user, 'Rent', 'Delete');
    await waitFor(() =>
      expect(store.getState().modals.modalStack).toMatchObject([
        { name: 'confirm-category-delete', options: { category: 'rent' } },
      ]),
    );
    expect(namesIn('Home')).toContain('Rent');
  });

  it('keeps the income group, which a budget cannot do without', async () => {
    await open();
    expect(
      screen.getByRole('button', { name: 'Add a category to Income' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'More for Income' }),
    ).toBeNull();
  });
});
