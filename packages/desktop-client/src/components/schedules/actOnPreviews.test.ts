import { beforeEach, expect, it } from 'vitest';

import { createTestAppStore } from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { actOnPreviews } from './actOnPreviews';

// A fake backend answers for the budget's engine, which has its own tests for
// what it refuses (`date-actions.test.ts`).
const setHandlers = installFakeBackend();

let posted: unknown[];
let paidDates: string[];

beforeEach(() => {
  posted = [];
  paidDates = [];
  setHandlers({
    'schedule/post-transaction': args => {
      const { date } = args as { date: string };
      if (paidDates.includes(date)) {
        return { error: 'date-changed' };
      }
      posted.push(args);
    },
  });
});

async function post(ids: string[]) {
  const store = createTestAppStore();
  await actOnPreviews('post-transaction', ids, store.dispatch);
  return store
    .getState()
    .notifications.notifications.map(({ message }) => message);
}

it('posts the dates the rows show, oldest first', async () => {
  const messages = await post([
    'preview/gym/2017-01-15',
    'preview/gym/2017-01-08',
  ]);
  expect(posted).toEqual([
    { id: 'gym', date: '2017-01-08', today: false },
    { id: 'gym', date: '2017-01-15', today: false },
  ]);
  expect(messages).toEqual([]);
});

it('says so once when dates were refused, and still posts the rest', async () => {
  paidDates = ['2017-01-01', '2017-01-08'];
  const messages = await post([
    'preview/gym/2017-01-01',
    'preview/gym/2017-01-08',
    'preview/gym/2017-01-15',
  ]);
  expect(posted).toEqual([{ id: 'gym', date: '2017-01-15', today: false }]);
  expect(messages).toEqual([expect.stringMatching(/^Some dates/)]);
});
