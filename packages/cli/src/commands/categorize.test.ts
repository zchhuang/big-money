import * as api from '@actual-app/api';

import { signedInUserId } from './categorize';

vi.mock('@actual-app/api', () => ({
  internal: { send: vi.fn() },
}));

const send = vi.mocked(api.internal!.send);

// The feedback file is keyed by the person the server confirms (CATEGORIZATION.md).
it('uses the user ID the server confirmed for this session', async () => {
  send.mockResolvedValueOnce({
    offline: false,
    userId: 'fixture-person',
  } as never);
  await expect(signedInUserId()).resolves.toBe('fixture-person');
  expect(send).toHaveBeenCalledWith('subscribe-get-user');
});

it.each([
  ['signed out', null],
  ['offline', { offline: true }],
  ['without a user ID', { offline: false, userId: null }],
])('refuses when the session is %s', async (_case, user) => {
  send.mockResolvedValueOnce(user as never);
  await expect(signedInUserId()).rejects.toThrow('confirm who is signed in');
});
