import assert from 'node:assert/strict';
import test from 'node:test';
import { appendNotifications, inboxFilter, INBOX_STATUSES, INBOX_CATEGORIES, notificationDestination } from '../app/src/utils/notifications.js';

test('notification links open their specific post or relationship destination', () => {
  for (const kind of ['post_like', 'post_comment']) {
    assert.equal(notificationDestination({ kind, post_id: 'a/b?c', actor: { id: 'actor' } }), '/post/a%2Fb%3Fc');
  }
  assert.equal(notificationDestination({ kind: 'follow_request' }), '/cereri');
  assert.equal(notificationDestination({ kind: 'follow_accepted', actor: { id: 'a/b' } }), '/profile/a%2Fb');
});

test('unknown URL filters use the default and all supported values survive', () => {
  for (const options of [INBOX_STATUSES, INBOX_CATEGORIES]) {
    for (const option of options) assert.equal(inboxFilter(option.value, options), option.value);
    for (const value of [null, undefined, '', 'ALL', '<script>']) assert.equal(inboxFilter(value, options), 'all');
  }
});

test('overlapping pages deduplicate without mutating earlier rows', () => {
  const old = [{ id: 'a' }, { id: 'b' }];
  const incoming = [{ id: 'b' }, { id: 'c' }, { id: 'c' }];
  assert.deepEqual(appendNotifications(old, incoming), [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  assert.equal(old.length, 2);
  assert.equal(incoming.length, 3);
});
