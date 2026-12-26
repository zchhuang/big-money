import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { pushModal } from '#modals/modalsSlice';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';
import { useSelector } from '#redux';

import { UpdateValueModal } from './UpdateValueModal';

// The real dialog, opened and closed through the real store; a fake backend
// answers for the budget's engine. Tests run on 2017-01-01.
const setHandlers = installFakeBackend();

const options = {
  accountId: 'house',
  name: 'Fixture House',
  isProperty: true,
} as const;
const PURCHASE = 'property-purchase-house';

function OpenModals() {
  const stack = useSelector(state => state.modals.modalStack);
  return stack.map(modal =>
    modal.name === 'update-value' ? (
      <UpdateValueModal key={modal.name} {...modal.options} />
    ) : null,
  );
}

function setUp() {
  const store = createTestAppStore();
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <OpenModals />
    </TestProviders>,
  );
  const open = () =>
    act(() => {
      store.dispatch(pushModal({ modal: { name: 'update-value', options } }));
    });
  return { store, open };
}

describe('UpdateValueModal', () => {
  it('stays open until what was paid is saved, and opens again with it', async () => {
    let finishSave: () => void = () => undefined;
    const saved: unknown[] = [];
    setHandlers({
      query: () => ({ data: 50_000_000 }),
      'preferences/save': args => {
        saved.push(args);
        return new Promise<void>(resolve => {
          finishSave = resolve;
        });
      },
    });
    const { open } = setUp();
    open();

    await userEvent.type(await screen.findByLabelText('You paid'), '400000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(saved).toEqual([
        { id: PURCHASE, value: '{"price":40000000,"date":null}' },
      ]),
    );
    expect(screen.getByRole('dialog')).toBeVisible();

    act(() => finishSave());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    open();
    expect(await screen.findByLabelText('You paid')).toHaveValue('400,000.00');
  });

  it('says so when what was paid could not be saved', async () => {
    setHandlers({
      query: () => ({ data: 50_000_000 }),
      'preferences/save': () => Promise.reject(new Error('disk full')),
    });
    setUp().open();

    await userEvent.type(await screen.findByLabelText('You paid'), '400000');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The value could not be saved. Try again.',
    );
    expect(screen.getByLabelText('You paid')).toHaveValue('400000');
  });

  it('shows a purchase that arrives while it is open, and keeps it on Save', async () => {
    const saved: unknown[] = [];
    setHandlers({
      query: () => ({ data: 50_000_000 }),
      'preferences/save': args => void saved.push(args),
    });
    const { store, open } = setUp();
    open();
    expect(await screen.findByLabelText('You paid')).toHaveValue('');

    // From another device, by sync.
    const purchase = '{"price":40000000,"date":"2014-06-14"}';
    act(() => {
      store.dispatch(mergeSyncedPrefs({ [PURCHASE]: purchase }));
    });
    expect(screen.getByLabelText('You paid')).toHaveValue('400,000.00');
    expect(screen.getByLabelText('Bought on')).toHaveValue('2014-06-14');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(saved).toEqual([{ id: PURCHASE, value: purchase }]),
    );
  });
});
