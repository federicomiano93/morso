import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, memoryStorage } from '../js/store.js';
import { CATALOGUE } from '../js/exercise-catalogue.js';
import {
  MUSCLES, allExercises, patchExercise, patchSet, blankSet, cleanRoutine, commitWorkout, completeSet, editableWorkout, exerciseItem, exerciseSummary,
  finishWorkout, formatElapsed, formatRest, formatSet, formatTime, matchPrevious, moveItem, nextSet, parseTime,
  previousSets, recentExerciseIds, restJustEnded, restRemaining, routineErrorOrder, routineFromWorkout,
  searchExercises, startWorkout, statsLine, undoneCount, validateExercise, validateRoutine, withDateAndDuration, workoutStats,
} from '../js/workout.js';

const squat = { id: 'cat-squat', name: 'Barbell Squat', muscle: 'quadriceps', kind: 'weight' };
const pushup = { id: 'cat-pushup', name: 'Push-Ups', muscle: 'chest', kind: 'bodyweight' };
const plank = { id: 'cat-plank', name: 'Plank', muscle: 'abdominals', kind: 'time' };

const saved = (id, startedAt, exercises, over = {}) => ({
  id, type: 'workout', date: startedAt.slice(0, 10), name: 'W', routineId: null,
  startedAt, endedAt: new Date(new Date(startedAt).getTime() + 3600000).toISOString(), note: '', exercises, ...over,
});
const sq = (sets) => ({ exerciseId: 'cat-squat', name: 'Barbell Squat', muscle: 'quadriceps', kind: 'weight', restSec: 90, note: '', sets });

test('muscle list covers the catalogue and adds cardio and other', () => {
  const ids = MUSCLES.map((m) => m.id);
  for (const c of CATALOGUE) assert.ok(ids.includes(c.muscle), c.muscle);
  assert.ok(ids.includes('other') && ids.includes('cardio'));
});

// ---------- search ----------

test('search ignores spaces, hyphens, accents and case', () => {
  const list = [{ id: 'cat-1', name: 'Pullups' }, { id: 'cat-2', name: 'Pull-Up Negative' }, { id: 'cat-3', name: 'Crème Squat' }, { id: 'cat-4', name: 'Rowing' }];
  for (const q of ['pull up', 'pull-up', 'pullup', 'PULLUP']) {
    assert.deepEqual(searchExercises(list, q).map((x) => x.id), ['cat-1', 'cat-2'], q);
  }
  assert.deepEqual(searchExercises(list, 'creme').map((x) => x.id), ['cat-3']);
});

test('search finds every bench press, needing all words', () => {
  const real = searchExercises(CATALOGUE, 'bench press');
  assert.ok(real.length >= 5);
  for (const x of real) assert.match(x.name.toLowerCase().replace(/[^a-z]/g, ''), /bench.*press|press.*bench/);
  assert.equal(searchExercises(CATALOGUE, 'zzzz qqqq').length, 0);
});

test('search ranks own exercises first, then names starting with the query, then shorter', () => {
  const list = [
    { id: 'cat-a', name: 'Incline Bench Press' },
    { id: 'cat-b', name: 'Bench Press - Powerlifting' },
    { id: 'cat-c', name: 'Bench Press' },
    { id: 'own-1', name: 'Close Bench Press' },
  ];
  assert.deepEqual(searchExercises(list, 'bench press').map((x) => x.id), ['own-1', 'cat-c', 'cat-b', 'cat-a']);
});

test('search with an empty query returns everything and skips deleted exercises', () => {
  const list = [{ id: 'cat-a', name: 'A' }, { id: 'x', name: 'B', deleted: true }];
  assert.equal(searchExercises(list, '  ').length, 1);
  assert.equal(allExercises([{ id: 'x', name: 'B', deleted: true }, { id: 'y', name: 'C' }], list).length, 3);
});

test('validateExercise requires a name, a muscle and a kind', () => {
  assert.deepEqual(Object.keys(validateExercise({ name: ' ', muscle: '', kind: '' })).sort(), ['kind', 'muscle', 'name']);
  assert.deepEqual(validateExercise({ name: 'Landmine press', muscle: 'shoulders', kind: 'weight' }), {});
});

// ---------- time ----------

test('time input: seconds, m:ss and mm:ss, never NaN', () => {
  assert.equal(parseTime('90'), 90);
  assert.equal(parseTime('1:30'), 90);
  assert.equal(parseTime('20:00'), 1200);
  assert.equal(parseTime('1:00:00'), 3600);
  assert.equal(parseTime(' 45 '), 45);
  for (const bad of ['', 'abc', '1:75', '-5', '1:2:3:4', null, undefined, '1:', ':30']) assert.equal(parseTime(bad), null, String(bad));
  assert.equal(parseTime(-3), null);
  assert.equal(parseTime(99999999), 86400);
});

test('formatting of time, rest and sets', () => {
  assert.equal(formatTime(90), '1:30');
  assert.equal(formatTime(1200), '20:00');
  assert.equal(formatTime(5), '0:05');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(-4), '0:00');
  assert.equal(formatRest(0), 'Off');
  assert.equal(formatRest(45), '45s');
  assert.equal(formatRest(90), '1:30');
  assert.equal(formatSet({ kg: 80, reps: 8 }, 'weight'), '80 kg × 8');
  assert.equal(formatSet({ kg: 82.5, reps: 5 }, 'weight'), '82.5 kg × 5');
  assert.equal(formatSet({ kg: null, reps: 12 }, 'bodyweight'), '12 reps');
  assert.equal(formatSet({ kg: null, reps: 1 }, 'bodyweight'), '1 rep');
  assert.equal(formatSet({ kg: 10, reps: 8 }, 'bodyweight'), '+10 kg × 8');
  assert.equal(formatSet({ seconds: 90 }, 'time'), '1:30');
  assert.equal(formatSet(null, 'weight'), '–');
  assert.equal(formatSet({ kg: null, reps: null }, 'weight'), '–');
  assert.equal(formatElapsed('2026-11-05T10:00:00.000Z', new Date('2026-11-05T10:12:05.000Z')), '12:05');
});

// ---------- starting ----------

test('startWorkout builds an unticked draft from a routine, and an empty one without', () => {
  const routine = { id: 'r1', name: 'Push', exercises: [{ ...squat, exerciseId: 'cat-squat', restSec: 120, note: 'slow', sets: [{ type: 'warmup', kg: 40, reps: 10, seconds: null }, { type: 'normal', kg: 80, reps: 8, seconds: null }] }] };
  const d = startWorkout({ routine, now: new Date('2026-11-05T17:00:00Z'), id: 'w1' });
  assert.equal(d.id, 'w1');
  assert.equal(d.name, 'Push');
  assert.equal(d.routineId, 'r1');
  assert.equal(d.exercises[0].sets.length, 2);
  assert.equal(d.exercises[0].sets[0].done, false);
  assert.equal(d.exercises[0].sets[0].type, 'warmup');
  assert.equal(d.exercises[0].sets[1].kg, null, 'targets are placeholders, not typed values');
  assert.equal(d.exercises[0].sets[1].target.kg, 80);
  assert.equal(d.exercises[0].restSec, 120);
  const empty = startWorkout({ now: new Date('2026-11-05T17:00:00Z') });
  assert.equal(empty.name, 'Workout');
  assert.equal(empty.routineId, null);
  assert.deepEqual(empty.exercises, []);
  assert.equal(startWorkout({ name: ' Legs ' }).name, 'Legs');
});

test('exerciseItem starts with one empty set and a sensible rest', () => {
  const it = exerciseItem(squat);
  assert.equal(it.sets.length, 1);
  assert.equal(it.restSec, 90);
  assert.equal(exerciseItem(plank).restSec, 60);
});

// ---------- previous sets ----------

test('previousSets takes the most recent earlier workout containing the exercise', () => {
  const ws = [
    saved('a', '2026-11-01T10:00:00Z', [sq([{ type: 'normal', kg: 60, reps: 8 }])]),
    saved('b', '2026-11-03T10:00:00Z', [sq([{ type: 'normal', kg: 70, reps: 8 }])]),
    saved('c', '2026-11-04T10:00:00Z', [{ ...sq([]), exerciseId: 'other', sets: [{ type: 'normal', kg: 1, reps: 1 }] }]),
    saved('d', '2026-11-05T10:00:00Z', [sq([{ type: 'normal', kg: 99, reps: 1 }])], { deleted: true }),
  ];
  assert.equal(previousSets(ws, 'cat-squat')[0].kg, 70);
  assert.equal(previousSets(ws, 'cat-squat', '2026-11-03T10:00:00Z')[0].kg, 60, 'the workout itself is excluded');
  assert.equal(previousSets(ws, 'cat-squat', '2026-11-01T10:00:00Z'), null);
  assert.equal(previousSets(ws, 'nothing'), null);
  assert.equal(previousSets([], 'cat-squat'), null);
});

test('previous sets line up by position, warm-ups with warm-ups', () => {
  const prev = [{ type: 'warmup', kg: 40, reps: 10 }, { type: 'normal', kg: 80, reps: 8 }, { type: 'normal', kg: 82.5, reps: 6 }];
  const now = [{ type: 'normal' }, { type: 'warmup' }, { type: 'normal' }, { type: 'normal' }, { type: 'warmup' }];
  assert.equal(matchPrevious(prev, now, 0).kg, 80);
  assert.equal(matchPrevious(prev, now, 1).kg, 40);
  assert.equal(matchPrevious(prev, now, 2).kg, 82.5);
  assert.equal(matchPrevious(prev, now, 3), null);
  assert.equal(matchPrevious(prev, now, 4), null);
  assert.equal(matchPrevious(null, now, 0), null);
});

test('recent exercise ids, newest workout first', () => {
  const ws = [
    saved('a', '2026-11-01T10:00:00Z', [{ ...sq([]), exerciseId: 'old' }]),
    saved('b', '2026-11-03T10:00:00Z', [{ ...sq([]), exerciseId: 'new1' }, { ...sq([]), exerciseId: 'new2' }]),
  ];
  assert.deepEqual(recentExerciseIds(ws), ['new1', 'new2', 'old']);
  assert.deepEqual(recentExerciseIds(ws, 1), ['new1']);
});

// ---------- ticking a set ----------

test('ticking takes typed values, then the previous session, then the target', () => {
  const prev = { kg: 70, reps: 8 };
  const typed = { ...blankSet(), kg: '72,5', reps: '6' };
  const a = completeSet(typed, 'weight', prev);
  assert.equal(a.missing, null);
  assert.equal(a.set.kg, 72.5, 'comma decimal');
  assert.equal(a.set.reps, 6);
  assert.equal(a.set.done, true);
  const b = completeSet(blankSet(), 'weight', prev);
  assert.deepEqual([b.set.kg, b.set.reps], [70, 8]);
  const c = completeSet(blankSet('normal', { kg: 50, reps: 10 }), 'weight', null);
  assert.deepEqual([c.set.kg, c.set.reps], [50, 10]);
});

test('ticking an empty set with nothing to take highlights the missing field instead', () => {
  assert.equal(completeSet(blankSet(), 'weight', null).missing, 'kg');
  assert.equal(completeSet({ ...blankSet(), kg: '60' }, 'weight', null).missing, 'reps');
  assert.equal(completeSet(blankSet(), 'bodyweight', null).missing, 'reps');
  assert.equal(completeSet(blankSet(), 'time', null).missing, 'seconds');
  assert.equal(completeSet({ ...blankSet(), seconds: 'abc' }, 'time', null).missing, 'seconds');
  assert.equal(completeSet({ ...blankSet(), reps: 'x' }, 'bodyweight', null).missing, 'reps', 'half-typed text is not NaN');
});

test('weight accepts 0 kg, bodyweight needs no kg, time understands m:ss', () => {
  assert.equal(completeSet({ ...blankSet(), kg: '0', reps: '5' }, 'weight', null).missing, null);
  const bw = completeSet({ ...blankSet(), reps: '12' }, 'bodyweight', null);
  assert.equal(bw.missing, null);
  assert.equal(bw.set.kg, null);
  const t = completeSet({ ...blankSet(), seconds: '1:30' }, 'time', null);
  assert.equal(t.set.seconds, 90);
});

test('negative or garbage numbers are not accepted as typed values', () => {
  assert.equal(completeSet({ ...blankSet(), kg: '-5', reps: '5' }, 'weight', null).missing, 'kg');
});

test('nextSet copies the last set as a placeholder and is always a normal set', () => {
  const s = nextSet([{ ...blankSet('warmup'), kg: 40, reps: 10, done: true }]);
  assert.equal(s.type, 'normal');
  assert.deepEqual([s.target.kg, s.target.reps], [40, 10]);
  assert.equal(s.kg, null);
  assert.equal(s.done, false);
  assert.equal(nextSet([]).target.kg, null);
  assert.equal(nextSet([blankSet('normal', { kg: 60, reps: 5 })]).target.kg, 60);
});

test('moveItem swaps neighbours and ignores moves off the ends', () => {
  assert.deepEqual(moveItem([1, 2, 3], 1, -1), [2, 1, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 2, 1), [1, 2, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 0, -1), [1, 2, 3]);
});

// ---------- finishing ----------

function draftWith(sets, kind = 'weight', extra = {}) {
  const d = startWorkout({ now: new Date('2026-11-05T17:00:00Z'), id: 'w1' });
  return { ...d, ...extra, exercises: [{ ...exerciseItem({ ...squat, kind }), sets }] };
}

test('finishing keeps only done sets and strips draft fields', () => {
  const d = draftWith([
    { ...blankSet(), kg: 80, reps: 8, done: true },
    { ...blankSet(), kg: 80, reps: 8, done: false },
    { ...blankSet('warmup'), kg: 40, reps: 10, done: true },
  ]);
  const e = finishWorkout(d, new Date('2026-11-05T18:00:00Z'));
  assert.equal(e.type, 'workout');
  assert.equal(e.exercises[0].sets.length, 2);
  for (const s of e.exercises[0].sets) assert.deepEqual(Object.keys(s).sort(), ['kg', 'reps', 'seconds', 'type']);
  assert.equal(e.endedAt, '2026-11-05T18:00:00.000Z');
  assert.equal(e.id, 'w1');
  assert.equal('restEndsAt' in e, false);
  assert.equal(e.routineId, null);
});

test('finishing an empty or untouched workout returns null; exercises without done sets are dropped', () => {
  assert.equal(finishWorkout(startWorkout({})), null);
  assert.equal(finishWorkout(draftWith([blankSet()])), null);
  const d = draftWith([{ ...blankSet(), kg: 1, reps: 1, done: true }]);
  d.exercises.push({ ...exerciseItem(plank), sets: [blankSet()] });
  assert.equal(finishWorkout(d).exercises.length, 1);
});

test('finishing clamps numbers: never NaN, never negative, inapplicable fields null', () => {
  const e = finishWorkout(draftWith([{ ...blankSet(), kg: '-3', reps: 'abc', done: true }]));
  assert.deepEqual(e.exercises[0].sets[0], { type: 'normal', kg: 0, reps: 0, seconds: null });
  const bw = finishWorkout(draftWith([{ ...blankSet(), kg: '0', reps: '10', done: true }], 'bodyweight'));
  assert.deepEqual(bw.exercises[0].sets[0], { type: 'normal', kg: null, reps: 10, seconds: null });
  const t = finishWorkout(draftWith([{ ...blankSet(), kg: 5, reps: 5, seconds: '1:30', done: true }], 'time'));
  assert.deepEqual(t.exercises[0].sets[0], { type: 'normal', kg: null, reps: null, seconds: 90 });
  const frac = finishWorkout(draftWith([{ ...blankSet(), kg: '82,5', reps: '5.7', done: true }]));
  assert.equal(frac.exercises[0].sets[0].kg, 82.5);
  assert.equal(frac.exercises[0].sets[0].reps, 6);
});

test('a name left empty becomes "Workout"; the routine id is kept', () => {
  const e = finishWorkout(draftWith([{ ...blankSet(), kg: 1, reps: 1, done: true }], 'weight', { name: '  ', routineId: 'r9' }));
  assert.equal(e.name, 'Workout');
  assert.equal(e.routineId, 'r9');
});

test('undoneCount counts the sets that would be dropped', () => {
  const d = draftWith([{ ...blankSet(), done: true }, blankSet(), blankSet()]);
  assert.equal(undoneCount(d), 2);
});

test('commitWorkout saves and clears the draft; a full phone keeps the draft', () => {
  const store = createStore(memoryStorage());
  const d = draftWith([{ ...blankSet(), kg: 80, reps: 8, done: true }]);
  store.saveDraft('workout', d);
  const r = commitWorkout(store, d, new Date('2026-11-05T18:00:00Z'));
  assert.equal(r.ok, true);
  assert.equal(store.getDraft('workout'), null);
  assert.equal(store.listEntries('workout').length, 1);

  const m = memoryStorage();
  const full = createStore(m);
  full.saveDraft('workout', d);
  const realSet = m.setItem;
  m.setItem = (k) => { if (k.startsWith('morso:day:')) throw new Error('QuotaExceededError'); return realSet(k); };
  const bad = commitWorkout(full, d);
  assert.deepEqual([bad.ok, bad.reason], [false, 'storage']);
  assert.ok(full.getDraft('workout'), 'the draft survives');

  const none = commitWorkout(store, startWorkout({}));
  assert.deepEqual([none.ok, none.reason], [false, 'empty']);
});

test('finishing twice from a retry does not duplicate the entry (same id)', () => {
  const store = createStore(memoryStorage());
  const d = draftWith([{ ...blankSet(), kg: 80, reps: 8, done: true }]);
  commitWorkout(store, d);
  commitWorkout(store, d);
  assert.equal(store.listEntries('workout').length, 1);
});

// ---------- stats ----------

test('workout stats: duration, normal sets and volume (warm-ups excluded, bodyweight counts added kg)', () => {
  const e = saved('s', '2026-11-05T17:00:00Z', [
    sq([{ type: 'warmup', kg: 40, reps: 10 }, { type: 'normal', kg: 80, reps: 8 }, { type: 'normal', kg: 82.5, reps: 5 }]),
    { exerciseId: 'p', name: 'Push-Ups', muscle: 'chest', kind: 'bodyweight', restSec: 60, note: '', sets: [{ type: 'normal', kg: null, reps: 15 }, { type: 'normal', kg: 10, reps: 8 }] },
    { exerciseId: 'pl', name: 'Plank', muscle: 'abdominals', kind: 'time', restSec: 60, note: '', sets: [{ type: 'normal', kg: null, reps: null, seconds: 60 }] },
  ]);
  const s = workoutStats(e);
  assert.equal(s.durationMin, 60);
  assert.equal(s.sets, 5);
  assert.equal(s.volume, 80 * 8 + 82.5 * 5 + 10 * 8);
  assert.equal(statsLine(e), '60 min · 5 sets · 1,133 kg');
  assert.deepEqual(workoutStats({ startedAt: 'x', endedAt: 'y', exercises: [] }), { durationMin: 0, sets: 0, volume: 0, exercises: 0 });
});

// ---------- rest timer ----------

test('rest remaining is computed from timestamps and never negative', () => {
  const end = Date.parse('2026-11-05T17:02:00Z');
  assert.equal(restRemaining(end, Date.parse('2026-11-05T17:00:00Z')), 120);
  assert.equal(restRemaining(end, Date.parse('2026-11-05T17:01:59.100Z')), 1);
  assert.equal(restRemaining(end, end), 0);
  assert.equal(restRemaining(end, end + 3600000), 0, 'long past its end');
  assert.equal(restRemaining(null, end), 0);
  assert.equal(restRemaining(undefined, end), 0);
  assert.equal(restRemaining('junk', end), 0);
});

test('the end of a rest is announced only if it just happened, not when the app is reopened later', () => {
  const end = 1_000_000;
  assert.equal(restJustEnded(end, end + 500), true);
  assert.equal(restJustEnded(end, end - 1), false);
  assert.equal(restJustEnded(end, end + 60000), false);
  assert.equal(restJustEnded(null, end), false);
});

// ---------- routines ----------

test('a saved workout becomes a routine with its sets as targets', () => {
  const e = saved('s', '2026-11-05T17:00:00Z', [sq([{ type: 'warmup', kg: 40, reps: 10, seconds: null }, { type: 'normal', kg: 80, reps: 8, seconds: null }])]);
  const r = routineFromWorkout(e, '  Leg day ', { id: 'r1', now: 'now' });
  assert.equal(r.name, 'Leg day');
  assert.equal(r.id, 'r1');
  assert.deepEqual(r.exercises[0].sets, e.exercises[0].sets);
  assert.equal(r.exercises[0].restSec, 90);
  // and it can be started again
  const d = startWorkout({ routine: r });
  assert.equal(d.exercises[0].sets[1].target.kg, 80);
});

test('routine validation: name, exercises, sets and numbers; errors jump in screen order', () => {
  assert.deepEqual(Object.keys(validateRoutine({ name: '', exercises: [] })), ['name', 'exercises']);
  const r = { name: 'x', exercises: [{ kind: 'weight', sets: [] }, { kind: 'weight', sets: [{ kg: 'abc', reps: '8' }] }, { kind: 'time', sets: [{ seconds: '1:99' }] }] };
  const errs = validateRoutine(r);
  assert.deepEqual(Object.keys(errs).sort(), ['e0-addset', 'e1s0-kg', 'e2s0-seconds']);
  const order = routineErrorOrder(r);
  assert.ok(order.indexOf('e0-addset') < order.indexOf('e1s0-kg'));
  assert.deepEqual(validateRoutine({ name: 'ok', exercises: [{ kind: 'weight', sets: [{ kg: '', reps: null }] }] }), {}, 'targets may be empty');
});

test('cleanRoutine turns text targets into numbers and nulls', () => {
  const c = cleanRoutine({ id: 'r', name: ' Push ', exercises: [{ ...exerciseItem(squat), sets: [{ type: 'normal', kg: '80,5', reps: '', seconds: null }] }] }, 'T');
  assert.equal(c.name, 'Push');
  assert.deepEqual(c.exercises[0].sets[0], { type: 'normal', kg: 80.5, reps: null, seconds: null });
  assert.equal(c.createdAt, 'T');
});

test('exerciseSummary shortens long routines', () => {
  const r = { exercises: ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name })) };
  assert.equal(exerciseSummary(r), 'A, B, C +2 more');
  assert.equal(exerciseSummary({ exercises: [] }), 'No exercises yet');
});

// ---------- editing a past workout ----------

test('a saved workout opens for editing with every set done, and saves back through finishWorkout', () => {
  const e = saved('s', '2026-11-05T17:00:00Z', [sq([{ type: 'normal', kg: 80, reps: 8, seconds: null }])], { createdAt: 'c' });
  const d = editableWorkout(e);
  assert.equal(undoneCount(d), 0);
  const back = finishWorkout(d, new Date('2026-11-06T00:00:00Z'));
  assert.deepEqual(back.exercises, e.exercises);
  assert.equal(back.endedAt, e.endedAt, 'the recorded end time is kept');
  assert.equal(back.createdAt, 'c');
});

test('changing the date and duration moves the workout and keeps its time of day', () => {
  const d = withDateAndDuration({ startedAt: new Date(2026, 10, 5, 17, 30).toISOString() }, '2026-11-03', 45);
  const start = new Date(d.startedAt);
  assert.equal(`${start.getFullYear()}-${start.getMonth() + 1}-${start.getDate()} ${start.getHours()}:${start.getMinutes()}`, '2026-11-3 17:30');
  assert.equal(d.date, '2026-11-03');
  assert.equal((new Date(d.endedAt) - start) / 60000, 45);
  assert.equal((new Date(withDateAndDuration({ startedAt: d.startedAt }, '2026-11-03', -5).endedAt) - start), 0);
});

test('typed text that is not a number is never replaced silently by a placeholder', () => {
  const prev = { kg: 70, reps: 8 };
  assert.equal(completeSet({ ...blankSet(), kg: 'abc', reps: '5' }, 'weight', prev).missing, 'kg');
  assert.equal(completeSet({ ...blankSet(), kg: '60', reps: 'x' }, 'weight', prev).missing, 'reps');
  assert.equal(completeSet({ ...blankSet(), kg: '60' }, 'weight', prev).set.reps, 8, 'empty fields still take the previous value');
});

test('patchSet and patchExercise leave the original untouched', () => {
  const d = draftWith([blankSet(), blankSet()]);
  const next = patchSet(d, 0, 1, { kg: '5' });
  assert.equal(d.exercises[0].sets[1].kg, null);
  assert.equal(next.exercises[0].sets[1].kg, '5');
  assert.equal(patchExercise(d, 0, { note: 'x' }).exercises[0].note, 'x');
  assert.equal(d.exercises[0].note, '');
});
