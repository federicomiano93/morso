import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyFood, e1rm, exerciseHistory, newRecords, niceTicks, records, trainedExercises, validateWeight, weightSeries, workoutsPerWeek,
} from '../js/progress.js';
import { entry } from '../testlib/helpers.mjs';

const w = (id, date, sets, over = {}) => ({
  id, type: 'workout', date, startedAt: `${date}T10:00:00.000Z`,
  exercises: [{ exerciseId: 'bench', name: 'Bench', kind: 'weight', sets, ...over }],
});
const s = (kg, reps, over = {}) => ({ type: 'normal', kg, reps, seconds: null, ...over });

test('one-rep estimate: exact at one rep, Epley above, nothing for long or empty sets', () => {
  assert.equal(e1rm(100, 1), 100);
  assert.equal(e1rm(100, 10), 133.3);
  assert.equal(e1rm(100, 13), null);
  assert.equal(e1rm(0, 5), null);
  assert.equal(e1rm('abc', 5), null);
});

test('history has one point per workout, in order, without warm-ups', () => {
  const h = exerciseHistory([w('b', '2026-11-05', [s(80, 8)]), w('a', '2026-11-02', [s(150, 5, { type: 'warmup' }), s(70, 8), s(75, 5)])], 'bench');
  assert.deepEqual(h.map((p) => p.date), ['2026-11-02', '2026-11-05']);
  assert.equal(h[0].kg, 75);
  assert.equal(h[0].volume, 70 * 8 + 75 * 5);
  assert.deepEqual(exerciseHistory([w('c', '2026-11-02', [s(20, 10, { type: 'warmup' })])], 'bench'), []);
});

test('a record keeps the first day it was reached', () => {
  const r = records(exerciseHistory([w('a', '2026-11-02', [s(80, 5)]), w('b', '2026-11-05', [s(80, 5)])], 'bench'));
  assert.deepEqual(r.kg, { value: 80, date: '2026-11-02' });
});

test('new records: beaten values only, never on the first session, never against later workouts', () => {
  const first = w('a', '2026-11-02', [s(80, 5)]);
  const second = w('b', '2026-11-05', [s(82.5, 5)]);
  const third = w('c', '2026-11-08', [s(80, 5)]);
  assert.deepEqual(newRecords(first, [first]), []);
  assert.deepEqual(newRecords(second, [first, second, third]).map((r) => [r.type, r.value, r.previous]), [['kg', 82.5, 80], ['e1rm', 96.3, 93.3]]);
  assert.deepEqual(newRecords(third, [first, second, third]), []);
  assert.deepEqual(newRecords(second, [{ ...first, deleted: true }, second]), []);
});

test('bodyweight and timed exercises use reps and seconds', () => {
  const body = records(exerciseHistory([w('a', '2026-11-02', [s(null, 12), s(10, 6)], { kind: 'bodyweight' })], 'bench'));
  assert.equal(body.reps.value, 12);
  assert.equal(body.kg.value, 10);
  const time = records(exerciseHistory([w('a', '2026-11-02', [s(null, null, { seconds: 90 })], { kind: 'time' })], 'bench'));
  assert.deepEqual(Object.keys(time), ['seconds']);
});

test('trained exercises are listed by last session', () => {
  const other = w('c', '2026-11-03', [s(20, 10)], { exerciseId: 'curl', name: 'Curl' });
  const list = trainedExercises([w('a', '2026-11-02', [s(80, 5)]), other, w('b', '2026-11-05', [s(80, 5)])]);
  assert.deepEqual(list.map((x) => [x.exerciseId, x.sessions]), [['bench', 2], ['curl', 1]]);
});

test('weight average covers the seven days up to each weigh-in', () => {
  const kg = (date, v) => ({ id: `weight-${date}`, type: 'weight', date, kg: v });
  const list = weightSeries([kg('2026-11-08', 78), kg('2026-11-01', 90), kg('2026-11-02', 80), kg('2026-11-03', 'x')]);
  assert.deepEqual(list.map((x) => x.avg), [90, 85, 79]);
});

test('weight input accepts commas and refuses impossible values', () => {
  assert.equal(validateWeight('78,4'), '');
  for (const bad of ['', 'abc', '7', '4000']) assert.notEqual(validateWeight(bad), '');
});

test('days with no food are gaps, not zeros', () => {
  const days = { '2026-11-02': { entries: [entry({ group: 'vegetables', grams: 120 })] } };
  const rows = dailyFood((d) => days[d] || { entries: [] }, '2026-11-01', '2026-11-02');
  assert.equal(rows[0].fruit, null);
  assert.equal(rows[1].fruit, 0);
  assert.equal(rows[1].vegetables, 1.5);
});

test('workouts per week includes empty weeks', () => {
  const rows = workoutsPerWeek([w('a', '2026-11-08', []), w('b', '2026-11-02', []), w('c', '2025-01-01', [])], '2026-11-11', 3);
  assert.deepEqual(rows, [{ start: '2026-10-26', count: 0 }, { start: '2026-11-02', count: 2 }, { start: '2026-11-09', count: 0 }]);
});

test('axis ticks are round, increasing and cover the data, also for equal or odd values', () => {
  assert.deepEqual(niceTicks(0, 80), [0, 20, 40, 60, 80]);
  for (const [a, b] of [[78.2, 79.1], [80, 80], [0, 0], [0.1, 0.3], [0, 12345]]) {
    const t = niceTicks(a, b);
    assert.ok(t[0] <= a && t[t.length - 1] >= b, `${a}..${b}: ${t}`);
    assert.ok(t.length >= 2 && t.length <= 8, `${t}`);
    assert.ok(t.every((x, i) => i === 0 || x > t[i - 1]));
  }
  assert.deepEqual(niceTicks(NaN, 1), [0, 1]);
});
