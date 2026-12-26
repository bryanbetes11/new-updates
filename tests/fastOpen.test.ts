import assert from 'node:assert/strict';
import { createConversationOpener } from '../src/lib/conversationOpener';
import { linkEventCards, warmCardImages, type EventCards } from '../src/lib/eventCardPreview';
import { createSessionSnapshotCache } from '../src/lib/deviceCacheStore';

let requests = 0;
const opener = createConversationOpener(async id => ({ id, request: ++requests }));
opener.start('a');
opener.start('a');
assert.equal(opener.take('b'), undefined);
assert.deepEqual(await opener.take('a'), { id: 'a', request: 1 });
assert.equal(opener.take('a'), undefined);
opener.start('b');
opener.start('c');
assert.equal(opener.take('b'), undefined);
opener.clear();
assert.equal(opener.take('c'), undefined);

const sets: EventCards['sets'] = {
  service: { status: 'approved', submitted_at: null, created_at: '', artworkUrls: ['https://i.ytimg.com/vi/test/hq720.jpg'] },
  rehearsal: { status: 'draft', submitted_at: null, created_at: '' },
  other: { status: 'approved', submitted_at: null, created_at: '', artworkUrls: ['https://example.invalid/cover'] },
};
linkEventCards([{id:'rehearsal', linked_event_id:'service'}], sets);
assert.equal(sets.rehearsal, sets.service);
const urls: string[] = [];
const previous = Object.getOwnPropertyDescriptor(globalThis, 'Image');
try {
  Object.defineProperty(globalThis, 'Image', { configurable:true, value: class {
    set src(value: string) { urls.push(value); }
  } });
  warmCardImages([{id:'rehearsal'}, {id:'service'}, {id:'other'}], sets);
  assert.deepEqual(urls, sets.service.artworkUrls);
} finally {
  if (previous) Object.defineProperty(globalThis, 'Image', previous);
  else Reflect.deleteProperty(globalThis, 'Image');
}

let time = 1;
const session = createSessionSnapshotCache(() => time);
await session.activate('owner');
await session.write('owner', 'events:cards', sets);
assert.deepEqual(session.peek('owner', 'events:cards'), sets);
assert.equal(session.peek('other', 'events:cards'), undefined);
const clearing = session.clear('owner',['events:cards']);
assert.equal(session.peek('owner', 'events:cards'), undefined);
await clearing;
await session.write('owner', 'library:videos', ['demo']);
time += 300001;
assert.equal(session.peek('owner', 'library:videos'), undefined);
await session.write('owner', 'events:home', sets);
const logout = session.activate(null);
assert.equal(session.peek('owner', 'events:home'), undefined);
await logout;
