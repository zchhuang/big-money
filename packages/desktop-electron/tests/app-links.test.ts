import assert from 'node:assert/strict';

import { test } from 'vitest';

import { createAppLinkStore } from '../app-links';

test('keeps the latest link until it is taken once', () => {
  const links = createAppLinkStore();
  assert.equal(links.take(), null);
  assert.equal(links.receive('bigmoney://budget'), true);
  assert.equal(links.receive('BigMoney://wealth'), true);
  assert.equal(links.take(), 'BigMoney://wealth');
  assert.equal(links.take(), null);
});

test('refuses other schemes and oversized links', () => {
  const links = createAppLinkStore();
  assert.equal(links.receive('https://example.com'), false);
  assert.equal(links.receive(`bigmoney://search?q=${'a'.repeat(3000)}`), false);
  assert.equal(links.take(), null);
});
