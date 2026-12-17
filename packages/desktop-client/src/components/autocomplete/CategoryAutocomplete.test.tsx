import { useState } from 'react';

import { initServer } from '@actual-app/core/platform/client/connection';
import type { CategoryGroupEntity } from '@actual-app/core/types/models';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { categoryQueries } from '#budget';
import { SpreadsheetProvider } from '#hooks/useSpreadsheet';
import { createTestQueryClient, TestProviders } from '#mocks';

import { CategoryAutocomplete } from './CategoryAutocomplete';

function group(
  id: string,
  name: string,
  categories: { id: string; name: string; hidden?: boolean }[],
  isIncome = false,
): CategoryGroupEntity {
  return {
    id,
    name,
    is_income: isIncome,
    categories: categories.map(c => ({ ...c, group: id, is_income: isIncome })),
  };
}

vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);
vi.mock('#hooks/useSyncedPref', () => ({
  useSyncedPref: () => [undefined, vi.fn()],
}));

const onSelect = vi.fn();
const onUpdate = vi.fn();
let created: { name: string; args: unknown }[];

/** A server that keeps the categories it is asked to make. */
async function renderMenu({ canCreate = true, value = 'food' } = {}) {
  let grouped = [
    group('usual', 'Usual Expenses', [
      { id: 'food', name: 'Food' },
      { id: 'gym', name: 'Gym', hidden: true },
    ]),
    group('bills', 'Bills', [{ id: 'power', name: 'Power' }]),
    group('income', 'Income', [{ id: 'salary', name: 'Salary' }], true),
  ];
  created = [];
  initServer({
    'get-categories': async () => ({
      grouped,
      list: grouped.flatMap(g => g.categories ?? []),
    }),
    'get-cell': async () => ({ name: 'cell', value: 0 }),
    'category-create': async args => {
      created.push({ name: 'category-create', args });
      const { name, groupId } = args as { name: string; groupId: string };
      grouped = grouped.map(g =>
        g.id === groupId
          ? {
              ...g,
              categories: [
                { id: 'made', name, group: groupId },
                ...(g.categories ?? []),
              ],
            }
          : g,
      );
      return 'made';
    },
    'categorization-add-category': async args => {
      created.push({ name: 'categorization-add-category', args });
      return { id: 'made-standard' };
    },
  });

  function Menu() {
    const [chosen, setChosen] = useState<string | null>(value);
    return (
      <CategoryAutocomplete
        focused
        clearOnBlur={false}
        showBalances={false}
        value={chosen}
        canCreate={canCreate}
        onUpdate={onUpdate}
        onSelect={(id, name) => {
          onSelect(id, name);
          setChosen(id);
        }}
      />
    );
  }

  const queryClient = createTestQueryClient();
  await queryClient.prefetchQuery(categoryQueries.list());
  render(
    <TestProviders queryClient={queryClient}>
      <SpreadsheetProvider>
        <Menu />
      </SpreadsheetProvider>
    </TestProviders>,
  );
  const input = screen.getByRole('textbox');
  await userEvent.click(input);
  await userEvent.clear(input);
  onUpdate.mockClear();
  return input;
}

const offers = () =>
  screen
    .queryAllByTestId(/^create-category-/)
    .map(element => element.textContent);

/** Lets the menu's own timeout and the fake server run. */
async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
  });
}

beforeEach(() => {
  onSelect.mockReset();
  onUpdate.mockReset();
});

afterEach(() => {
  global.__resetWorld();
});

describe('creating a category from a menu', () => {
  it('asks for the group and then chooses the new category', async () => {
    const input = await renderMenu();
    await userEvent.type(input, ' Dog  walker');
    expect(offers()).toEqual(['Create category "Dog walker"']);

    await userEvent.keyboard('{Enter}');
    expect(onSelect).not.toHaveBeenCalled();
    expect(offers()).toEqual([
      'Usual ExpensesSuggested',
      'Bills',
      'Income',
      'Back to categories',
    ]);

    await userEvent.keyboard('{ArrowDown}{Enter}');
    await waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith('made', 'Dog walker'),
    );
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(created).toEqual([
      {
        name: 'category-create',
        args: {
          name: 'Dog walker',
          groupId: 'bills',
          isIncome: false,
          hidden: false,
        },
      },
    ]);
    expect(input).toHaveValue('Dog walker');
  });

  it('works with the mouse and keeps typing in the field', async () => {
    const input = await renderMenu();
    await userEvent.type(input, 'Dog walker');
    await userEvent.click(screen.getByTestId('create-category-named'));
    expect(input).toHaveFocus();
    await userEvent.click(screen.getByText('Income'));
    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(created[0].args).toMatchObject({
      groupId: 'income',
      isIncome: true,
    });
  });

  it('picks the best match on Enter, even with the offer in view', async () => {
    const input = await renderMenu();
    await userEvent.type(input, 'Foo');
    expect(offers()).toEqual(['Create category "Foo"']);
    await userEvent.keyboard('{Enter}');
    await settle();
    expect(onSelect).toHaveBeenCalledWith('food', expect.anything());
    expect(created).toEqual([]);
  });

  it('goes back from the group step with Escape, Back or typing', async () => {
    const input = await renderMenu();
    await userEvent.type(input, 'Dog walker{Enter}{Escape}');
    expect(offers()).toEqual(['Create category "Dog walker"']);
    expect(input).toHaveValue('Dog walker');

    await userEvent.keyboard('{Enter}');
    await userEvent.click(screen.getByText('Back to categories'));
    expect(offers()).toEqual(['Create category "Dog walker"']);

    await userEvent.keyboard('{Enter}s');
    expect(offers()).toEqual(['Create category "Dog walkers"']);
    await settle();
    expect(onSelect).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });

  it('never reports a category that does not exist as the choice', async () => {
    const input = await renderMenu();
    await userEvent.type(input, 'Dog walker{Enter}{ArrowDown}');
    expect(onUpdate.mock.calls.map(([id]) => id)).not.toContainEqual(
      expect.stringContaining('new-category'),
    );
    // Leaving now keeps what was chosen before.
    expect(onUpdate.mock.lastCall?.[0]).toBe('food');
  });

  it('offers the standard category that means the same first', async () => {
    const input = await renderMenu();
    await userEvent.type(input, 'vacation');
    expect(offers()).toEqual([
      'Create category "Travel"Standard category, in Living',
      'Create category "vacation"',
    ]);
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith('made-standard', 'Travel'),
    );
    expect(created).toEqual([
      { name: 'categorization-add-category', args: { key: 'travel' } },
    ]);
  });

  it('offers a standard name once, whatever its case', async () => {
    const input = await renderMenu();
    await userEvent.type(input, 'travel');
    expect(offers()).toEqual([
      'Create category "Travel"Standard category, in Living',
    ]);
  });

  it('refuses a name that is blank or already used', async () => {
    const input = await renderMenu();
    await userEvent.type(input, '   ');
    expect(offers()).toEqual([]);
    await userEvent.clear(input);
    await userEvent.type(input, 'food');
    expect(offers()).toEqual([]);
  });

  it('says when the name belongs to a hidden category', async () => {
    const input = await renderMenu();
    await userEvent.type(input, 'gym');
    expect(offers()).toEqual([
      expect.stringContaining('"Gym" already exists, but it is hidden.'),
    ]);
    await userEvent.keyboard('{Enter}');
    await userEvent.click(screen.getByTestId('create-category-hidden'));
    await settle();
    expect(onSelect).not.toHaveBeenCalled();
    expect(created).toEqual([]);
  });

  it('offers nothing in a menu that only looks categories up', async () => {
    const input = await renderMenu({ canCreate: false });
    await userEvent.type(input, 'Dog walker');
    expect(offers()).toEqual([]);
  });
});
