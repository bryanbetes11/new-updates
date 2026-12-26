import assert from 'node:assert/strict';
import { createSessionSnapshotCache } from '../src/lib/deviceCacheStore';

let time = 1000;
const cache = createSessionSnapshotCache(() => time);
const scope = 'user:church';
await cache.activate(scope);
const events = [{ id: 'event' }];
await cache.write(scope, 'events:list', events);
events.length = 0;
assert.deepEqual((await cache.read(scope, 'events:list'))?.value, [{ id: 'event' }]);
await cache.write(scope, 'library:videos', ['video']);
await cache.clear(scope, ['events:list']);
assert.equal(await cache.read(scope, 'events:list'), null);
assert.deepEqual((await cache.read(scope, 'library:videos'))?.value, ['video']);
time += 300001;
assert.equal(await cache.read(scope, 'library:videos'), null);
for (const next of [null, 'user:other', 'other:church']) {
  await cache.write(scope, 'library:songs-sets', ['song']);
  const pending = cache.read(scope, 'library:songs-sets');
  await cache.activate(next);
  assert.equal(await pending, null);
  await cache.activate(scope);
  assert.equal(await cache.read(scope, 'library:songs-sets'), null);
}
