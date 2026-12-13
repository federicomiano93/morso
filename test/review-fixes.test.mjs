// Regressions found by the review before the first full release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage } from '../js/store.js';
import { blankSet, cleanRoutine, completeAll, editableWorkout, finishWorkout, previousSession, setHint, setName, startWorkout, withDateAndDuration } from '../js/workout.js';
import { rescaleIngredient } from '../js/recipes.js';
import { summariseWeek } from '../tools/summary-lib.mjs';

const squat = (sets, over = {}) => ({ exerciseId: 'sq', name: 'Squat', muscle: 'quadriceps', kind: 'weight', restSec: 90, note: '', sets, ...over });
const set = (kg, reps) => ({ type: 'normal', kg, reps, seconds: null });

/** Storage that refuses writes to keys for which `full(key)` is true. */
function fullStorage(full) {
  const s = memoryStorage();
  const write = s.setItem;
  s.setItem = (k, v) => { if (full(k)) throw new Error('quota'); write(k, v); };
  return s;
}

test('correcting a past workout never drops a set', () => {
  const draft = editableWorkout({ id: 'w', exercises: [squat([set(80, 8), set(80, 6)])] });
  draft.exercises[0].sets[1] = { ...draft.exercises[0].sets[1], kg: '85,5', done: false };
  const { draft: done, missing } = completeAll(draft);
  assert.equal(missing, null);
  assert.deepEqual(finishWorkout({ ...done, startedAt: 'x', endedAt: 'y' }).exercises[0].sets.map((s) => [s.kg, s.reps]), [[80, 8], [85.5, 6]]);
});

test('an emptied or unreadable value in a past workout is reported, not guessed', () => {
  const w = editableWorkout({ id: 'w', exercises: [squat([set(80, 8)]), squat([set(60, 8), set(60, null)])] });
  assert.deepEqual(completeAll(w).missing, { ei: 1, si: 1, field: 'reps' });
  const added = { ...w, exercises: [squat([{ ...blankSet('normal', { kg: 70, reps: 5 }) }])] };
  assert.deepEqual(completeAll(added).missing, { ei: 0, si: 0, field: 'kg' }, 'a hint is never saved as a fact');
});

test('changed routine targets are suggested once, then last session leads again', () => {
  const past = [{ type: 'workout', startedAt: '2026-11-05T10:00:00.000Z', exercises: [squat([set(80, 8)])] }];
  const saved = cleanRoutine({ id: 'r', name: 'Legs', exercises: [squat([set(80, 8)])] }, '2026-11-01T10:00:00.000Z');
  const hint = (routine, workouts) => {
    const ex = startWorkout({ routine }).exercises[0];
    const session = previousSession(workouts, 'sq');
    return setHint(ex, ex.sets[0], session, session.sets[0]);
  };
  assert.equal(hint(saved, [{ ...past[0], exercises: [squat([set(82.5, 8)])] }]).kg, 82.5, 'older targets lose');
  const raised = cleanRoutine({ ...saved, exercises: [squat([set('85', '8')])] }, '2026-11-06T10:00:00.000Z', saved);
  assert.equal(hint(raised, past).kg, 85);
  const renamed = cleanRoutine({ ...raised, name: 'Leg day' }, '2026-12-01T10:00:00.000Z', raised);
  assert.equal(renamed.exercises[0].targetsAt, '2026-11-06T10:00:00.000Z', 'a new name is not a new target');
  assert.equal(hint(renamed, [...past, { ...past[0], startedAt: '2026-11-08T10:00:00.000Z', exercises: [squat([set(87.5, 8)])] }]).kg, 87.5);
});

test('editing a workout without changing its date keeps the exact start', () => {
  // The day it was logged on, not the day this machine's time zone would give.
  const d = withDateAndDuration({ date: '2026-11-04', startedAt: '2026-11-05T23:30:00.000Z' }, '2026-11-04', 60);
  assert.equal(d.startedAt, '2026-11-05T23:30:00.000Z');
  assert.equal(d.endedAt, '2026-11-06T00:30:00.000Z');
});

test('a mistyped weight does not damage an ingredient when it rescales from the opened line', () => {
  const line = { grams: 150, kcal: 34.5, protein: 4.4, carbs: 2.1, fat: 0.6 };
  assert.equal(rescaleIngredient(line, 1).fat, 0);
  assert.deepEqual(rescaleIngredient(line, 150), line);
});

test('a day is never saved without its "to sync" mark', () => {
  const store = createStore(fullStorage((k) => k === 'morso:meta'));
  assert.equal(store.putEntries('2026-11-05', [{ id: 'a' }]), false);
  assert.equal(store.getDay('2026-11-05').entries.length, 0);
  assert.equal(store.putFood({ id: 'f', name: 'x' }), false);
  assert.equal(store.getLibrary().foods.length, 0);
});

test('a move to another day happens on both days or on neither', () => {
  let full = false;
  const store = createStore(fullStorage((k) => full && k === 'morso:day:2026-11-05'));
  const original = { id: 'w', type: 'workout', date: '2026-11-05', updatedAt: '2026-11-05T10:00:00.000Z' };
  const moved = { ...original, date: '2026-11-06', updatedAt: '2026-11-07T10:00:00.000Z' };
  store.putEntries('2026-11-05', [original]);
  full = true;
  assert.equal(store.moveEntry(original, moved), false);
  assert.deepEqual(store.listEntries('workout').map((w) => w.date), ['2026-11-05']);
  full = false;
  assert.equal(store.moveEntry(original, moved), true);
  assert.deepEqual(store.listEntries('workout').map((w) => w.date), ['2026-11-06']);
  assert.equal(store.getDay('2026-11-05').entries[0].deleted, true);
});

test('a workout draft that does not fit is held in memory while the app is open', () => {
  let full = false;
  const store = createStore(fullStorage(() => full));
  store.saveDraft('workout', { n: 1 });
  full = true;
  assert.equal(store.saveDraft('workout', { n: 2 }, { keep: true }), false);
  assert.equal(store.getDraft('workout').n, 2);
  assert.equal(store.saveDraft('fast', { n: 1 }), false);
  assert.equal(store.getDraft('fast'), null, 'only when asked: a fast that did not start must not look started');
  store.clearDraft('workout');
  assert.equal(store.getDraft('workout'), null);
});

test('weekly summary: half-logged days, today and planned meals never make a week "low"', () => {
  let n = 0;
  const meal = (date, m) => ({ id: `f${++n}`, type: 'food', date, meal: m, name: 'Oats', group: 'starches', grams: 50, kcal: 100, protein: 4, carbs: 20, fat: 1 });
  const days = (...list) => {
    const map = new Map();
    for (const e of list) map.set(e.date, { entries: [...(map.get(e.date)?.entries || []), e] });
    return map;
  };
  const [mon, tue, wed, thu, fri] = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'];
  const half = summariseWeek(mon, days(meal(mon, 'breakfast'), meal(tue, 'breakfast'), meal(wed, 'breakfast')), '2026-11-20');
  assert.deepEqual([half.enough, half.lowFruit, half.lowVegetables], [false, false, false]);
  const two = (d) => [meal(d, 'breakfast'), meal(d, 'lunch')];
  const current = summariseWeek(mon, days(...two(mon), ...two(tue), ...two(wed), ...two(thu), ...two(fri)), wed);
  assert.equal(current.loggedDays, 3, 'planned days are not logged days');
  assert.equal(current.pastDays, 3);
  assert.equal(current.enough, false, 'today is not over');
  assert.equal(summariseWeek(mon, days(...two(mon), ...two(tue), ...two(wed)), '2026-11-20').lowFruit, true);
});

test('messages number sets as the screen does, without counting warm-ups', () => {
  const sets = [{ ...set(40, 10), type: 'warmup' }, set(80, 8), set(80, 6)];
  assert.deepEqual([0, 1, 2].map((i) => setName(sets, i)), ['the warm-up set', 'set 1', 'set 2']);
});
