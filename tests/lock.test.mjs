import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLock, verdict, isLocked, channelKeyFrom, hashCode, checkCode } from '../src/lib/lock.js';

const lock = makeLock({ days: 7, smart: true, channels: ['@PhysicsWallah', 'https://www.youtube.com/@mitocw/videos'], now: 1000 });
const v = (o) => ({ page: 'watch', title: '', channel: '', channelKeys: [], genre: '', tags: [], ...o });

test('approved channels play; everything else is blocked', () => {
  assert.deepEqual(lock.channels, ['@physicswallah', '@mitocw']);
  assert.equal(verdict(lock, v({ channelKeys: ['@physicswallah'], title: 'anything' })).allow, true);
  assert.equal(verdict(lock, v({ channelKeys: ['@carryminati'], title: 'Roast', genre: 'Entertainment' })).allow, false);
  assert.equal(verdict(lock, v({})).allow, false, 'nothing known = blocked');
});

test('a look-alike channel name does not get in', () => {
  const byName = { ...lock, channels: ['n:physics wallah'] };
  assert.equal(verdict(byName, v({ channelKeys: ['@fakewallah', 'n:physics wallah'] })).allow, false);
});

test('shorts and music are always blocked, even from approved channels', () => {
  for (const page of ['short', 'music']) assert.equal(verdict(lock, v({ page, channelKeys: ['@physicswallah'] })).allow, false);
});

test('other channels need YouTube\'s own educational category AND a lesson-like title', () => {
  const ok = { title: 'Calculus Lecture 4', genre: 'Education' };
  assert.equal(verdict(lock, v(ok)).allow, true);
  assert.equal(verdict(lock, v({ ...ok, genre: 'Entertainment' })).allow, false, 'title alone is not enough');
  assert.equal(verdict(lock, v({ ...ok, genre: '' })).allow, false);
  assert.equal(verdict(lock, v({ title: 'Funny physics lecture prank', genre: 'Education' })).allow, false, 'distraction words block');
  assert.equal(verdict(lock, v({ title: 'Our summer trip', genre: 'Education' })).allow, false);
  assert.equal(verdict({ ...lock, smart: false }, v(ok)).allow, false);
});

test('lock duration and partner code', async () => {
  assert.equal(isLocked(lock, 1000 + 6 * 86400000), true);
  assert.equal(isLocked(lock, 1000 + 8 * 86400000), false);
  assert.equal(makeLock({ days: 99999 }).until - makeLock({ days: 99999 }).since, 365 * 86400000);
  const withCode = { ...lock, code: await hashCode('trusted-123') };
  assert.equal(await checkCode(withCode, 'trusted-123'), true);
  assert.equal(await checkCode(withCode, 'trusted-124'), false);
  assert.equal(await checkCode(lock, ''), false);
  assert.equal(channelKeyFrom('UC' + 'a'.repeat(22)), 'id:UC' + 'a'.repeat(22));
});
