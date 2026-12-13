import test from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY_COLLECTIONS, emptyLibrary, mergeLibrary } from '../js/model.js';
import { createStore, memoryStorage } from '../js/store.js';
import { createSync } from '../js/sync.js';
import { entry, fakeGitHub } from '../testlib/helpers.mjs';

const rec = (id, updatedAt, over = {}) => ({ id, name: id, createdAt: '2026-11-01T00:00:00.000Z', updatedAt, ...over });

test('every library collection is merged by id, newest wins', () => {
  for (const c of LIBRARY_COLLECTIONS) {
    const local = { ...emptyLibrary(), [c]: [rec('a', '2026-11-02'), rec('b', '2026-11-05', { name: 'new' })] };
    const remote = { ...emptyLibrary(), [c]: [rec('b', '2026-11-03', { name: 'old' }), rec('c', '2026-11-02')] };
    const merged = mergeLibrary(local, remote)[c];
    assert.deepEqual(merged.map((r) => r.id), ['a', 'b', 'c'], c);
    assert.equal(merged[1].name, 'new', c);
  }
});

test('a library written by an older app (no routines yet) merges without losing routines', () => {
  const local = { ...emptyLibrary(), routines: [rec('r', '2026-11-02')] };
  const merged = mergeLibrary(local, { version: 1, foods: [], meals: [] });
  assert.equal(merged.routines.length, 1);
});

test('collections this version does not know are kept, from either side', () => {
  assert.deepEqual(mergeLibrary(emptyLibrary(), { version: 2, foods: [], future: [1] }).future, [1]);
  assert.deepEqual(mergeLibrary({ ...emptyLibrary(), future: [2] }, null).future, [2]);
});

test('a library saved before routines existed opens with empty lists', () => {
  const storage = memoryStorage();
  storage.setItem('morso:library', JSON.stringify({ version: 1, foods: [rec('f', '2026-11-02')], meals: [] }));
  const lib = createStore(storage).getLibrary();
  assert.equal(lib.foods.length, 1);
  assert.deepEqual(lib.routines, []);
  assert.deepEqual(lib.recipes, []);
});

test('routines sync to GitHub and come back on another phone', async () => {
  const github = fakeGitHub();
  const one = createStore(memoryStorage());
  one.putRecord('routines', rec('push', '2026-11-02T10:00:00.000Z'));
  assert.equal((await createSync({ store: one, github }).run()).state, 'ok');
  const two = createStore(memoryStorage());
  assert.equal((await createSync({ store: two, github }).run()).state, 'ok');
  assert.equal(two.getLibrary().routines[0].id, 'push');
});

test('putRecord refuses an unknown collection', () => {
  assert.throws(() => createStore(memoryStorage()).putRecord('foodz', rec('x', '2026-11-02')));
});

test('listDates and listEntries find saved days in order and skip deleted entries and other types', () => {
  const s = createStore(memoryStorage());
  s.putEntries('2026-11-03', [entry({ id: 'w2', type: 'workout', date: '2026-11-03' }), entry({ id: 'f1', date: '2026-11-03' })]);
  s.putEntries('2026-10-30', [entry({ id: 'w1', type: 'workout', date: '2026-10-30' }), entry({ id: 'w0', type: 'workout', deleted: true })]);
  s.saveDraft('workout', { name: 'x' });
  assert.deepEqual(s.listDates(), ['2026-10-30', '2026-11-03']);
  assert.deepEqual(s.listEntries('workout').map((e) => e.id), ['w1', 'w2']);
  assert.deepEqual(s.listEntries('workout', { from: '2026-11-01' }).map((e) => e.id), ['w2']);
  assert.deepEqual(s.listEntries('food').map((e) => e.id), ['f1']);
});

test('drafts survive reopening the app and never wait to be synced', () => {
  const storage = memoryStorage();
  const s = createStore(storage);
  assert.equal(s.getDraft('workout'), null);
  s.saveDraft('workout', { name: 'Push' });
  assert.equal(createStore(storage).getDraft('workout').name, 'Push');
  assert.deepEqual(s.dirtyDays(), []);
  assert.equal(s.libraryDirty(), false);
  s.clearDraft('workout');
  assert.equal(s.getDraft('workout'), null);
});

test('a workout in a day file does not change the food totals or the sync of that day', async () => {
  const github = fakeGitHub();
  const s = createStore(memoryStorage());
  s.putEntries('2026-11-02', [entry(), entry({ id: 'w', type: 'workout', exercises: [] })]);
  await createSync({ store: s, github }).run();
  const remote = JSON.parse(github.files.get('diary/2026-11-02.json').text);
  assert.deepEqual(remote.entries.map((e) => e.type).sort(), ['food', 'workout']);
});
