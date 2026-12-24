import test from 'node:test';
import assert from 'node:assert/strict';
import { appendMessages, mergeLatest } from '../app/src/utils/messages.js';

const message = (id, second, read = false) => ({ id, read, created_at: `2026-12-24T10:00:${String(second).padStart(2, '0')}Z` });
const ids = (list) => list.map((item) => item.id).join('');

test('joining pages keeps order and drops repeated messages', () => {
  assert.equal(ids(appendMessages([message('a', 1), message('b', 2)], [message('b', 2), message('c', 3), message('c', 3)])), 'abc');
});

test('the newest page brings arrivals, read marks and removals', () => {
  const shown = [message('a', 1), message('b', 2), message('c', 3), message('d', 4)];
  const merged = mergeLatest(shown, [message('b', 2, true), message('d', 4), message('e', 5)]);
  assert.equal(ids(merged), 'abde');
  assert.equal(merged[1].read, true);
  assert.equal(merged[2], shown[3], 'unchanged messages keep their identity');
});

test('an older view without shared messages is replaced, and an empty page clears it', () => {
  assert.equal(ids(mergeLatest([message('a', 1)], [message('x', 30), message('y', 31)])), 'xy');
  assert.deepEqual(mergeLatest([message('a', 1)], []), []);
});
