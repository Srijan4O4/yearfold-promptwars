import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { cacheKey, ResponseCache } from '../server/request-limits.ts';

test('only pristine bundled reviews share cache entries between workspaces', () => {
  const demo = { sample: 'personal', year: 2026, ai: true, revisions: [], privateIds: [] };
  const key = (changes, path = '/api/review') => cacheKey(path, { ...demo, cacheScope: randomUUID(), ...changes });
  assert.equal(key(), key());
  assert.notEqual(key(), key({ sample: 'team' }));
  assert.notEqual(key(), key({ year: 2025 }));
  for (const patch of [{ privateIds: ['example'] }, { records: [] }, { revisions: [{ note: 'edit' }] }]) {
    assert.notEqual(key(patch), key(patch));
  }
  for (const path of ['/api/ask', '/api/story']) assert.notEqual(key({}, path), key({}, path));
});

test('cache keys isolate tabs, routes, and privacy changes and require Gemini consent', () => {
  const first = { ai: true, cacheScope: randomUUID(), terms: 'example' };
  const hash = cacheKey('/api/story', first);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(cacheKey('/api/story', first), hash);
  assert.notEqual(cacheKey('/api/story', { ...first, terms: 'updated' }), hash);
  assert.notEqual(cacheKey('/api/story', { ...first, cacheScope: randomUUID() }), hash);
  assert.notEqual(cacheKey('/api/ask', first), hash);
  assert.equal(cacheKey('/api/story', { ...first, ai: false }), null);
  assert.equal(cacheKey('/api/story', { ai: true }), null);
});

test('cache coalesces requests, evicts least-recently used entries, and skips fallback output', async () => {
  const cache = new ResponseCache(2);
  let calls = 0;
  const live = async () => ({ engine: 'gemini', number: ++calls });
  const duplicates = await Promise.all([cache.run('one', live), cache.run('one', live)]);
  assert.deepEqual(duplicates[0], duplicates[1]);
  assert.equal(calls, 1);
  await cache.run('two', live);
  await cache.run('one', live);
  await cache.run('three', live);
  assert.equal((await cache.run('one', live)).number, 1);
  assert.equal((await cache.run('two', live)).number, 4);
  assert.equal((await cache.run('fallback', async () => ({ engine: 'local' }))).engine, 'local');
  assert.equal((await cache.run('fallback', live)).number, 5);
});

test('cache expiry is enforced even if a paused instance has not run its cleanup timer', async context => {
  context.mock.timers.enable({ apis: ['Date'] });
  const cache = new ResponseCache(2, 3000);
  let calls = 0;
  const live = async () => ({ engine: 'gemini', number: ++calls });
  await cache.run('one', live);
  context.mock.timers.tick(2999);
  assert.equal((await cache.run('one', live)).number, 1);
  context.mock.timers.tick(1);
  assert.equal((await cache.run('one', live)).number, 2);
});
