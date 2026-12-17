import { send } from '@actual-app/core/platform/client/connection';
import type { CategoryGroupEntity } from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { resetTestProviders, TestProviders } from '#mocks';

import { StandardCategories } from './StandardCategories';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const group = (name: string, categories: string[]): CategoryGroupEntity => ({
  id: name,
  name,
  is_income: name === 'Income',
  categories: categories.map(category => ({
    id: category,
    name: category,
    group: name,
    is_income: name === 'Income',
  })),
});

let result: unknown;
let applied: Array<{ included: string[]; moves: Record<string, string> }>;

beforeEach(() => {
  resetTestProviders();
  result = { ok: true };
  applied = [];
  const grouped = [
    group('Mine', ['Coffee', 'Odd']),
    group('Income', ['Salary', 'Starting Balances']),
  ];
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    if (name === 'get-categories') {
      return { grouped, list: grouped.flatMap(g => g.categories ?? []) };
    }
    if (name === 'categorization-apply-standard-set') {
      applied.push(args as (typeof applied)[number]);
      return result;
    }
    throw new Error(`Unexpected ${name}`);
  }) as typeof send);
});

async function open() {
  render(
    <TestProviders>
      <StandardCategories />
    </TestProviders>,
  );
  await screen.findByText('Match the standard set');
  return userEvent.setup();
}
const apply = () => screen.getByRole('button', { name: 'Apply' });

describe('StandardCategories', () => {
  it('shows a suggestion and changes nothing until Apply', async () => {
    const user = await open();
    expect(screen.getByLabelText('Coffee')).toHaveTextContent('Eating Out');
    expect(screen.getByLabelText('Odd')).toHaveTextContent('Keep as it is');
    expect(screen.queryByLabelText('Starting Balances')).toBeNull();
    expect(screen.getByText('From Coffee')).toBeVisible();
    expect(applied).toEqual([]);

    await user.click(apply());
    await waitFor(() => expect(applied).toHaveLength(1));
    expect(applied[0].moves).toEqual({
      Coffee: 'eating-out',
      Salary: 'paycheck',
    });
  });

  it('applies what the person chose instead', async () => {
    const user = await open();
    await user.click(screen.getByLabelText('Travel'));
    await user.click(screen.getByLabelText('Odd'));
    const menu = await screen.findByRole('menu');
    // Spending cannot become income.
    expect(within(menu).queryByText('Paycheck')).toBeNull();
    await user.click(within(menu).getByText('Shopping'));
    expect(screen.getByText('From Odd')).toBeVisible();

    await user.click(apply());
    await waitFor(() => expect(applied).toHaveLength(1));
    expect(applied[0].included).not.toContain('travel');
    expect(applied[0].moves).toMatchObject({ Odd: 'shopping' });
  });

  it('keeps a category whose destination is left out', async () => {
    const user = await open();
    await user.click(screen.getByLabelText('Eating Out'));
    expect(screen.getByLabelText('Coffee')).toHaveTextContent('Keep as it is');
    await user.click(
      screen.getByRole('button', { name: 'Back to suggestions' }),
    );
    expect(screen.getByLabelText('Coffee')).toHaveTextContent('Eating Out');
  });

  it('says so when the categories changed meanwhile', async () => {
    result = { error: 'changed' };
    const user = await open();
    await user.click(apply());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your categories changed in the meantime',
    );
  });
});
