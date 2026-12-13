// Progress over time: pure logic (no DOM, no storage). Unit-tested in test/progress.test.mjs.

import { PORTION_G, addDays, dayTotals, round1, toNum, visible } from './model.js';

// ---------- strength ----------

/** Beyond this many reps the one-rep estimate says little, so longer sets are not used for it. */
export const MAX_REPS_FOR_E1RM = 12;

/** Estimated one-rep maximum (Epley formula), or null when the set cannot give one. */
export function e1rm(kg, reps) {
  const k = toNum(kg);
  const r = toNum(reps);
  if (!k || !r || r > MAX_REPS_FOR_E1RM) return null;
  return round1(r === 1 ? k : k * (1 + r / 30));
}

const byStart = (a, b) => String(a.startedAt || a.date).localeCompare(String(b.startedAt || b.date));
const workSets = (exercise) => (exercise.sets || []).filter((s) => s && s.type !== 'warmup');
const max = (list) => list.reduce((m, v) => (v !== null && (m === null || v > m) ? v : m), null);

/** Best figures of one exercise in one workout; a figure that does not apply is null. */
function bests(sets, kind) {
  const num = (v) => toNum(v) || null; // zero is not an achievement
  return {
    kg: kind === 'time' ? null : max(sets.map((s) => num(s.kg))),
    e1rm: kind === 'weight' ? max(sets.map((s) => e1rm(s.kg, s.reps))) : null,
    reps: kind === 'bodyweight' ? max(sets.map((s) => num(s.reps))) : null,
    seconds: kind === 'time' ? max(sets.map((s) => num(s.seconds))) : null,
    volume: kind === 'time' ? null : Math.round(sets.reduce((v, s) => v + (toNum(s.kg) || 0) * (toNum(s.reps) || 0), 0)) || null,
  };
}

/** One point per workout that contains the exercise, oldest first. */
export function exerciseHistory(workouts, exerciseId) {
  const points = [];
  for (const w of visible(workouts).slice().sort(byStart)) {
    // The same exercise can be listed twice in a workout: it is still one session.
    const same = (w.exercises || []).filter((x) => x.exerciseId === exerciseId);
    const sets = same.flatMap(workSets);
    if (sets.length) points.push({ workoutId: w.id, date: w.date, kind: same[0].kind, ...bests(sets, same[0].kind) });
  }
  return points;
}

/** Which figures count as a record, per kind of exercise. */
export const RECORD_TYPES = { weight: ['kg', 'e1rm'], bodyweight: ['reps', 'kg'], time: ['seconds'] };

/** { kg: { value, date }, ... } : the best ever for each figure, on the first day it was reached. */
export function records(history) {
  const out = {};
  for (const p of history) {
    for (const type of RECORD_TYPES[p.kind] || []) {
      if (p[type] !== null && (!out[type] || p[type] > out[type].value)) out[type] = { value: p[type], date: p.date };
    }
  }
  return out;
}

/** Records beaten by `entry` compared with every other workout before it. The first time an exercise is done is not a record. */
export function newRecords(entry, workouts) {
  const earlier = visible(workouts).filter((w) => w.id !== entry.id && byStart(w, entry) < 0);
  const found = [];
  for (const id of new Set((entry.exercises || []).map((x) => x.exerciseId))) {
    const before = records(exerciseHistory(earlier, id));
    const now = records(exerciseHistory([entry], id));
    const name = entry.exercises.find((x) => x.exerciseId === id).name;
    for (const [type, r] of Object.entries(now)) {
      if (before[type] && r.value > before[type].value) found.push({ exerciseId: id, name, type, value: r.value, previous: before[type].value });
    }
  }
  return found;
}

/** Exercises ever done, most recent first: [{ exerciseId, name, kind, sessions, lastDate }]. */
export function trainedExercises(workouts) {
  const map = new Map();
  for (const w of visible(workouts).slice().sort(byStart)) {
    const seen = new Set();
    for (const x of w.exercises || []) {
      if (seen.has(x.exerciseId) || !workSets(x).length) continue;
      seen.add(x.exerciseId);
      const cur = map.get(x.exerciseId);
      map.delete(x.exerciseId); // re-insert, so the order follows the last session
      map.set(x.exerciseId, { exerciseId: x.exerciseId, name: x.name, kind: x.kind, sessions: (cur ? cur.sessions : 0) + 1, lastDate: w.date });
    }
  }
  return [...map.values()].reverse();
}

// ---------- body weight ----------

/** Weigh-ins oldest first, each with the average of the 7 days up to it (daily weight swings a lot). */
export function weightSeries(entries) {
  const list = visible(entries)
    .map((e) => ({ date: e.date, kg: toNum(e.kg) }))
    .filter((e) => e.kg)
    .sort((a, b) => a.date.localeCompare(b.date));
  return list.map((e) => {
    const from = addDays(e.date, -6);
    const near = list.filter((x) => x.date >= from && x.date <= e.date);
    return { ...e, avg: round1(near.reduce((s, x) => s + x.kg, 0) / near.length) };
  });
}

export function validateWeight(value) {
  const kg = toNum(value);
  if (kg === null) return 'Enter your weight in kg.';
  return kg >= 20 && kg <= 400 ? '' : 'Enter a weight between 20 and 400 kg.';
}

// ---------- by day and by week ----------

/** One row per day from `from` to `to`; portions and protein are null on days with no food logged. */
export function dailyFood(getDay, from, to) {
  const rows = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const food = visible(getDay(d).entries).filter((e) => !e.type || e.type === 'food');
    const t = food.length ? dayTotals(food) : null;
    rows.push({
      date: d,
      fruit: t ? (t.byGroup.fruit || 0) / PORTION_G : null,
      vegetables: t ? (t.byGroup.vegetables || 0) / PORTION_G : null,
      protein: t ? t.protein : null,
    });
  }
  return rows;
}

export const mondayOf = (date) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Workouts in each of the last `weeks` weeks (Monday to Sunday), oldest first, empty weeks included. */
export function workoutsPerWeek(workouts, today, weeks = 12) {
  const last = mondayOf(today);
  const rows = Array.from({ length: weeks }, (_, i) => ({ start: addDays(last, (i - weeks + 1) * 7), count: 0 }));
  for (const w of visible(workouts)) {
    const row = rows.find((r) => r.start === mondayOf(w.date));
    if (row) row.count += 1;
  }
  return rows;
}

// ---------- chart scales ----------

/** Round axis ticks that cover min..max, e.g. 0, 20, 40, 60. Works when all values are equal. */
export function niceTicks(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.05 || 1;
    lo = Math.max(0, lo - pad);
    hi += pad;
  }
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * mag >= raw * 0.999) * mag;
  const first = Math.floor(lo / step + 1e-9);
  const last = Math.ceil(hi / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(10)));
}
