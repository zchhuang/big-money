import {
  addNotification,
  reducer,
  removeUndoNotification,
} from './notificationsSlice';

describe('notices that offer Undo', () => {
  const start = reducer(undefined, { type: 'start' });
  const add = (state: typeof start, message: string, isUndo = false) =>
    reducer(state, addNotification({ notification: { message, isUndo } }));
  const messages = (state: typeof start) =>
    state.notifications.map(({ message }) => message);

  it('keeps only the latest, and leaves other notices alone', () => {
    const state = add(
      add(add(start, 'Synced'), 'Tag deleted', true),
      'Rule deleted',
      true,
    );
    expect(messages(state)).toEqual(['Synced', 'Rule deleted']);
  });

  it('goes once something was undone', () => {
    const state = add(add(start, 'Synced'), 'Rule deleted', true);
    expect(messages(reducer(state, removeUndoNotification()))).toEqual([
      'Synced',
    ]);
  });
});
