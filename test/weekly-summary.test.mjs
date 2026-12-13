// All data here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays } from '../js/model.js';
import { renderAll, summariseAll, summariseWeek, weekId, weekMarkdown, weekStart } from '../tools/summary-lib.mjs';
import { run } from '../tools/weekly-summary.mjs';
import { entry } from '../testlib/helpers.mjs';

const MON = '2026-11-02';
const TODAY = '2026-12-01';
let n = 0;
const food = (date, group, grams, over = {}) => entry({ id: `f${++n}`, date, group, grams, name: group, kcal: 100, protein: 10, ...over });
const daysOf = (...entries) => {
  const m = new Map();
  for (const e of entries) {
    if (!m.has(e.date)) m.set(e.date, { version: 1, date: e.date, entries: [] });
    m.get(e.date).entries.push(e);
  }
  return m;
};
const fullDay = (date, fruitG, vegG) => [
  food(date, 'fruit', fruitG, { meal: 'breakfast' }),
  food(date, 'vegetables', vegG, { meal: 'lunch' }),
];

test('weeks start on Monday and follow ISO numbering across the new year', () => {
  assert.equal(weekStart('2026-11-08'), MON);
  assert.equal(weekStart(MON), MON);
  assert.equal(weekId(MON), '2026-W45');
  assert.equal(weekId('2026-12-31'), '2026-W53');
  assert.equal(weekId('2027-01-03'), '2026-W53');
  assert.equal(weekId('2027-01-04'), '2027-W01');
  assert.equal(weekId('2024-12-30'), '2025-W01');
});

test('portions are averaged over logged days only, and unlogged days are listed, not counted as zero', () => {
  const w = summariseWeek(MON, daysOf(...fullDay(MON, 160, 240), ...fullDay('2026-11-04', 80, 80)), TODAY);
  assert.equal(w.loggedDays, 2);
  assert.equal(w.fruit, 1.5);
  assert.equal(w.vegetables, 2);
  assert.equal(w.daysOnTarget, 1);
  assert.deepEqual(w.missing, ['2026-11-03', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08']);
  assert.match(weekMarkdown(w, null), /do NOT read as fasting/);
});

test('low fruit or vegetables is only said with enough logged days', () => {
  const two = summariseWeek(MON, daysOf(...fullDay(MON, 10, 10), ...fullDay('2026-11-03', 10, 10)), TODAY);
  assert.equal(two.lowFruit, false);
  assert.match(weekMarkdown(two, null), /too few whole days to judge/);
  const three = summariseWeek(MON, daysOf(...fullDay(MON, 10, 400), ...fullDay('2026-11-03', 10, 400), ...fullDay('2026-11-04', 10, 400)), TODAY);
  assert.equal(three.lowFruit, true);
  assert.equal(three.lowVegetables, false);
  assert.match(weekMarkdown(three, null), /Fruit .*\*\*LOW\*\*/);
});

test('a day just below five portions is not counted as on target', () => {
  const w = summariseWeek(MON, daysOf(...fullDay(MON, 160, 239)), TODAY);
  assert.equal(w.daysOnTarget, 0);
});

test('in the current week future days and today are not reported missing', () => {
  const w = summariseWeek(MON, daysOf(...fullDay(MON, 160, 240)), '2026-11-04');
  assert.deepEqual(w.missing, ['2026-11-03']);
  assert.equal(w.pastDays, 3);
  assert.equal(w.inProgress, true);
});

test('deleted entries and other types do not count as food', () => {
  const w = summariseWeek(MON, daysOf(food(MON, 'fruit', 800, { deleted: true }), food(MON, 'fruit', 800, { type: 'water', ml: 500 })), TODAY);
  assert.equal(w.loggedDays, 0);
  assert.equal(w.fruit, null);
  assert.equal(w.water.avgMl, 500);
});

test('estimates, food group days and a single-meal day are reported', () => {
  const w = summariseWeek(MON, daysOf(food(MON, 'fish', 100, { estimate: true }), food(MON, 'fish', 100), food('2026-11-03', 'meat', 50)), TODAY);
  assert.equal(w.estimatedPct, 33);
  assert.equal(w.groups.find((g) => g.id === 'fish').days, 1);
  assert.equal(w.groups.find((g) => g.id === 'fish').gramsPerDay, 100);
  assert.deepEqual(w.incomplete, [MON, '2026-11-03']);
});

const workout = (date, over = {}) => ({
  id: `w${++n}`, type: 'workout', date, name: 'Push', startedAt: `${date}T17:00:00.000Z`, endedAt: `${date}T18:00:00.000Z`,
  exercises: [
    { exerciseId: 'a', name: 'Bench', muscle: 'chest', kind: 'weight', sets: [
      { type: 'warmup', kg: 200, reps: 10 }, { type: 'normal', kg: 80, reps: 8 }, { type: 'normal', kg: 80, reps: 10 }] },
    { exerciseId: 'b', name: 'Plank', muscle: 'abdominals', kind: 'time', sets: [{ type: 'normal', seconds: 90 }] },
  ],
  ...over,
});

test('workouts: warm-ups count for nothing, best set and sets per muscle are right', () => {
  const w = summariseWeek(MON, daysOf(workout(MON)), TODAY);
  assert.equal(w.workouts.count, 1);
  assert.equal(w.workouts.minutes, 60);
  assert.equal(w.workouts.sets, 3);
  assert.equal(w.workouts.volume, 80 * 18);
  assert.deepEqual(w.workouts.muscles, [['chest', 2], ['abdominals', 1]]);
  const md = weekMarkdown(w, null);
  assert.match(md, /Bench: 2 sets, best 80 kg × 10/);
  assert.match(md, /Plank: 1 set, best 1:30/);
  assert.doesNotMatch(md, /## Calories/);
});

test('broken numbers never show up as NaN', () => {
  const bad = workout(MON, { endedAt: 'nonsense', exercises: [{ name: 'X', kind: 'weight', sets: [{ type: 'normal', kg: 'abc', reps: null }] }] });
  const md = [...renderAll(daysOf(bad, food(MON, 'fruit', 'x', { kcal: undefined }), { id: 'k', type: 'weight', date: MON, kg: 'zz' }), TODAY).values()].join('\n');
  assert.doesNotMatch(md, /NaN|undefined|Infinity/);
});

test('weight, protein per kg and fasts appear, and the week before is compared', () => {
  const d = daysOf(
    ...fullDay('2026-10-26', 80, 80), ...fullDay(MON, 160, 240),
    { id: 'weight-1', type: 'weight', date: MON, kg: 80 },
    { id: 'x', type: 'fast', date: MON, startedAt: '2026-11-01T20:00:00.000Z', endedAt: '2026-11-02T12:00:00.000Z' },
  );
  const files = renderAll(d, TODAY);
  const md = files.get('2026-W45.md');
  assert.match(md, /Fruit \(80 g portions\) \| 2 \| 1 \|/);
  assert.match(md, /average 80 kg/);
  assert.match(md, /longest 16 h/);
  assert.match(md, /0\.3 g per kg/);
  assert.match(files.get('index.md'), /2026-W45[\s\S]*2026-W44/);
});

test('a gap week is skipped and not used as "week before"', () => {
  const d = daysOf(...fullDay('2026-10-19', 800, 800), ...fullDay(MON, 160, 240));
  assert.deepEqual(summariseAll(d, TODAY).map((w) => w.id), ['2026-W45', '2026-W43']);
  assert.match(renderAll(d, TODAY).get('2026-W45.md'), /Fruit \(80 g portions\) \| 2 \| – \|/);
});

test('a name cannot break the table', () => {
  const md = renderAll(daysOf(food(MON, 'fruit', 100, { name: 'Apple | pear\nplum' })), TODAY).get('2026-W45.md');
  assert.match(md, /Apple pear plum/);
});

test('the script writes only summaries, is repeatable and survives a broken day file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'morso-summary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.match(run(dir, TODAY).message, /No diary/);
  mkdirSync(join(dir, 'diary'));
  for (let i = 0; i < 3; i++) {
    const date = addDays(MON, i);
    writeFileSync(join(dir, 'diary', `${date}.json`), JSON.stringify({ version: 1, date, entries: fullDay(date, 160, 240) }));
  }
  writeFileSync(join(dir, 'diary', '2026-11-06.json'), '{broken');
  const first = run(dir, TODAY);
  assert.equal(first.weeks, 1);
  assert.equal(first.written, 2);
  assert.deepEqual(first.unreadable, ['2026-11-06.json']);
  const before = statSync(join(dir, 'summaries', 'index.md')).mtimeMs;
  assert.equal(run(dir, TODAY).written, 0);
  assert.equal(statSync(join(dir, 'summaries', 'index.md')).mtimeMs, before);
  assert.deepEqual(readdirSync(dir).sort(), ['diary', 'summaries']);
  assert.match(readFileSync(join(dir, 'summaries', '2026-W45.md'), 'utf8'), /3 of 7/);
});
