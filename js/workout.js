// Pure workout logic for Morso: no DOM, no storage details beyond the store interface. Unit-tested.
// A workout being done is a "draft" (same shape as the saved entry, plus `done` on each set and
// `restEndsAt`); finishing it produces the diary entry. Values typed by the user stay as text until
// the set is ticked, so half-typed input never becomes NaN.

import { dateStr, newId, nowIso, round1, toNum, visible } from './model.js';

// ---------- lists and labels ----------

export const MUSCLES = [
  ['abdominals', 'Abdominals'], ['abductors', 'Abductors'], ['adductors', 'Adductors'], ['biceps', 'Biceps'],
  ['calves', 'Calves'], ['cardio', 'Cardio'], ['chest', 'Chest'], ['forearms', 'Forearms'], ['glutes', 'Glutes'],
  ['hamstrings', 'Hamstrings'], ['lats', 'Lats'], ['lower back', 'Lower back'], ['middle back', 'Middle back'],
  ['neck', 'Neck'], ['quadriceps', 'Quadriceps'], ['shoulders', 'Shoulders'], ['traps', 'Traps'],
  ['triceps', 'Triceps'], ['other', 'Other'],
].map(([id, label]) => ({ id, label }));

export const KINDS = [
  { id: 'weight', label: 'Weight and reps' },
  { id: 'bodyweight', label: 'Bodyweight reps (added weight optional)' },
  { id: 'time', label: 'Time' },
];

export const muscleLabel = (id) => (MUSCLES.find((m) => m.id === id) || { label: 'Other' }).label;
export const kindLabel = (id) => (KINDS.find((k) => k.id === id) || { label: id }).label;
const isMuscle = (id) => MUSCLES.some((m) => m.id === id);
const isKind = (id) => KINDS.some((k) => k.id === id);

export const REST_OPTIONS = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];

export function defaultRest(kind) {
  return kind === 'weight' ? 90 : 60;
}

// ---------- numbers and time ----------

const MAX_SECONDS = 86400;

/** "90" = 90 s, "1:30" = 90 s, "20:00" = 1200 s, "1:00:00" = 3600 s. Returns whole seconds or null. */
export function parseTime(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.min(Math.round(value), MAX_SECONDS) : null;
  const text = String(value ?? '').trim().replace(',', '.');
  if (!text) return null;
  const parts = text.split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.slice(1).some((n) => n >= 60)) return null;
  const total = nums.reduce((acc, n) => acc * 60 + n, 0);
  return Math.min(Math.round(total), MAX_SECONDS);
}

/** Seconds as m:ss (or h:mm:ss from an hour up). Never negative. */
export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export const formatRest = (sec) => (sec ? (sec < 60 ? `${sec}s` : formatTime(sec)) : 'Off');

/** A number for display without trailing zeros ("82.5", "80"). */
export function numText(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return String(v);
}

const wholeOrNull = (v) => {
  const n = toNum(v);
  return n === null ? null : Math.round(n);
};
const kgOrNull = (v) => {
  const n = toNum(v);
  return n === null ? null : Math.round(n * 100) / 100;
};

/** Value of a set field as a number (kg/reps/seconds) or null; text such as "1:30" is understood. */
export function fieldValue(field, value) {
  if (field === 'seconds') return parseTime(value);
  if (field === 'reps') return wholeOrNull(value);
  return kgOrNull(value);
}

/** "80 kg × 8", "12 reps", "+10 kg × 8", "1:30". */
export function formatSet(set, kind) {
  if (!set) return '–';
  if (kind === 'time') {
    const s = parseTime(set.seconds);
    return s === null ? '–' : formatTime(s);
  }
  const kg = toNum(set.kg);
  const reps = toNum(set.reps);
  if (kind === 'bodyweight') {
    if (kg > 0) return reps === null ? `+${numText(kg)} kg` : `+${numText(kg)} kg × ${reps}`;
    return reps === null ? '–' : `${reps} ${reps === 1 ? 'rep' : 'reps'}`;
  }
  if (kg === null && reps === null) return '–';
  if (reps === null) return `${numText(kg)} kg`;
  return `${numText(kg ?? 0)} kg × ${reps}`;
}

/** Elapsed time since an ISO start, as m:ss / h:mm:ss. */
export function formatElapsed(startedAt, now = Date.now()) {
  return formatTime((new Date(now).getTime() - new Date(startedAt).getTime()) / 1000);
}

// ---------- exercises ----------

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const squash = (s) => fold(s).replace(/[^a-z0-9]/g, '');
export const isOwnExercise = (ex) => !String(ex.id || '').startsWith('cat-');

/** Own exercises and the built-in catalogue as one list (a deleted own exercise is left out). */
export function allExercises(own, catalogue) {
  return [...visible(own), ...(catalogue || [])];
}

/**
 * Every word of the query must appear in the name; spaces and hyphens are ignored so "pull up",
 * "pull-up" and "pullup" all find "Pullups". Own exercises first, then names starting with the
 * query, then shorter names.
 */
export function searchExercises(list, query) {
  const words = fold(query).split(/[\s-]+/).map((w) => w.replace(/[^a-z0-9]/g, '')).filter(Boolean);
  const whole = words.join('');
  const found = visible(list)
    .map((ex) => ({ ex, key: squash(ex.name) }))
    .filter(({ key }) => words.every((w) => key.includes(w)));
  const rank = ({ ex, key }) => [isOwnExercise(ex) ? 0 : 1, whole && key.startsWith(whole) ? 0 : 1, key.length];
  return found
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
      return a.ex.name.localeCompare(b.ex.name);
    })
    .map(({ ex }) => ex);
}

/** Exercise ids from the most recently done, for the picker's "Recent" section. */
export function recentExerciseIds(workouts, limit = 12) {
  const ids = [];
  const sorted = visible(workouts).filter((w) => w.type === 'workout').sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  for (const w of sorted) {
    for (const ex of w.exercises || []) if (!ids.includes(ex.exerciseId)) ids.push(ex.exerciseId);
    if (ids.length >= limit) break;
  }
  return ids.slice(0, limit);
}

export function validateExercise(ex) {
  const e = {};
  if (!String(ex.name || '').trim()) e.name = 'Give the exercise a name.';
  if (!isMuscle(ex.muscle)) e.muscle = 'Choose the main muscle.';
  if (!isKind(ex.kind)) e.kind = 'Choose what a set records.';
  return e;
}

export function newExerciseRecord({ name, muscle, equipment = '', kind }, { now = nowIso(), id = newId() } = {}) {
  return { id, name: String(name).trim(), muscle, equipment: String(equipment || '').trim(), kind, createdAt: now, updatedAt: now };
}

// ---------- sets and exercises inside a workout or routine ----------

const emptyTarget = () => ({ kg: null, reps: null, seconds: null });

/** A new, empty, unticked set. `target` shows as placeholder text. */
export function blankSet(type = 'normal', target = emptyTarget()) {
  return { type, kg: null, reps: null, seconds: null, done: false, target: { ...emptyTarget(), ...target } };
}

/** A workout/routine exercise built from a library or catalogue exercise. */
export function exerciseItem(ex, { sets = 1 } = {}) {
  return {
    exerciseId: ex.id, name: ex.name, muscle: ex.muscle, kind: ex.kind,
    restSec: defaultRest(ex.kind), note: '',
    sets: Array.from({ length: sets }, () => blankSet()),
  };
}

/** Set values as the user would type them: draft text, or the number. Empty -> ''. */
export const inputText = (v) => (v === null || v === undefined ? '' : String(v));

/** Clean a set (from a draft, a routine or a saved entry) to the saved shape. */
export function cleanSet(set, kind, { fillZero = false } = {}) {
  const type = set && set.type === 'warmup' ? 'warmup' : 'normal';
  const kg = kgOrNull(set && set.kg);
  const reps = wholeOrNull(set && set.reps);
  const seconds = parseTime(set && set.seconds);
  if (kind === 'time') return { type, kg: null, reps: null, seconds: seconds ?? (fillZero ? 0 : null) };
  if (kind === 'bodyweight') return { type, kg: kg > 0 ? kg : null, reps: reps ?? (fillZero ? 0 : null), seconds: null };
  return { type, kg: kg ?? (fillZero ? 0 : null), reps: reps ?? (fillZero ? 0 : null), seconds: null };
}

/**
 * What a set would hold if ticked now: typed value, else the previous session's, else the target.
 * Returns the ticked set, or `missing` naming the first field the user must fix or fill in. Text that
 * was typed but is not a valid number is never replaced silently by a placeholder.
 */
export function completeSet(set, kind, prev) {
  const fields = kind === 'time' ? ['seconds'] : ['kg', 'reps'];
  const vals = {};
  for (const f of fields) {
    const raw = set[f];
    const typed = raw !== null && raw !== undefined && String(raw).trim() !== '';
    let v;
    if (typed) {
      v = fieldValue(f, raw);
      if (v === null) return { set, missing: f };
    } else {
      v = prev ? fieldValue(f, prev[f]) : null;
      if (v === null) v = fieldValue(f, set.target && set.target[f]);
    }
    vals[f] = v;
  }
  if (kind === 'time') {
    if (!vals.seconds) return { set, missing: 'seconds' };
    return { set: { ...set, done: true, seconds: vals.seconds }, missing: null };
  }
  if (kind !== 'bodyweight' && vals.kg === null) return { set, missing: 'kg' };
  if (!vals.reps) return { set, missing: 'reps' };
  const kg = kind === 'bodyweight' ? (vals.kg > 0 ? vals.kg : null) : vals.kg;
  return { set: { ...set, done: true, kg, reps: vals.reps }, missing: null };
}

/** The previous session's set that lines up with set `index` (warm-ups with warm-ups, normal with normal, by position). */
export function matchPrevious(prevSets, sets, index) {
  if (!prevSets || !sets[index]) return null;
  const type = sets[index].type === 'warmup' ? 'warmup' : 'normal';
  const nth = sets.slice(0, index).filter((s) => (s.type === 'warmup' ? 'warmup' : 'normal') === type).length;
  return prevSets.filter((s) => (s.type === 'warmup' ? 'warmup' : 'normal') === type)[nth] || null;
}

/** A new set after the last one, using the last set's values (typed or placeholder) as its placeholder. */
export function nextSet(sets) {
  const last = sets[sets.length - 1];
  if (!last) return blankSet();
  const t = last.target || emptyTarget();
  return blankSet('normal', {
    kg: last.kg ?? t.kg, reps: last.reps ?? t.reps, seconds: last.seconds ?? t.seconds,
  });
}

export function moveItem(list, index, delta) {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const copy = list.slice();
  [copy[index], copy[to]] = [copy[to], copy[index]];
  return copy;
}

/** A set as the screen numbers it: warm-ups are "W" and do not count. */
export function setName(sets, si) {
  if (sets[si].type === 'warmup') return 'the warm-up set';
  return `set ${sets.slice(0, si + 1).filter((s) => s.type !== 'warmup').length}`;
}

export const removeAt = (list, index) => list.filter((_, i) => i !== index);
export const replaceAt = (list, index, value) => list.map((x, i) => (i === index ? value : x));

/** Immutable updates of one exercise / one set inside a draft or routine. */
export const patchExercise = (draft, ei, patch) => ({ ...draft, exercises: replaceAt(draft.exercises, ei, { ...draft.exercises[ei], ...patch }) });
export const patchSet = (draft, ei, si, patch) => {
  const ex = draft.exercises[ei];
  return patchExercise(draft, ei, { sets: replaceAt(ex.sets, si, { ...ex.sets[si], ...patch }) });
};

export const doneCount = (draft) => draft.exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.done).length, 0);
export const undoneCount = (draft) => draft.exercises.reduce((n, ex) => n + ex.sets.filter((s) => !s.done).length, 0);

// ---------- starting, finishing ----------

const when = (now) => (now instanceof Date ? now : new Date(now ?? Date.now()));

/** A routine's (or saved workout's) exercises as unticked sets with targets. */
function draftExercises(exercises) {
  return (exercises || []).map((ex) => ({
    exerciseId: ex.exerciseId, name: ex.name, muscle: ex.muscle, kind: ex.kind,
    restSec: Number.isFinite(Number(ex.restSec)) ? Math.max(0, Math.round(Number(ex.restSec))) : defaultRest(ex.kind),
    note: ex.note || '',
    targetsAt: ex.targetsAt || null,
    sets: (ex.sets || []).map((s) => blankSet(s.type, { kg: s.kg ?? null, reps: s.reps ?? null, seconds: s.seconds ?? null })),
  }));
}

export function startWorkout({ name = '', routine = null, now = new Date(), id = newId() } = {}) {
  const t = when(now);
  return {
    id, type: 'workout', date: dateStr(t),
    name: String(name || (routine && routine.name) || '').trim() || 'Workout',
    routineId: routine ? routine.id : null,
    startedAt: nowIso(t), endedAt: null, note: '',
    exercises: draftExercises(routine && routine.exercises),
    restEndsAt: null,
    source: 'app',
  };
}

/**
 * The previous session's sets for an exercise: from the most recent earlier workout that contains it.
 * `beforeStartedAt` (ISO) excludes the workout being looked at and anything after it.
 */
export function previousSets(workouts, exerciseId, beforeStartedAt = null) {
  const session = previousSession(workouts, exerciseId, beforeStartedAt);
  return session ? session.sets : null;
}

/** The same, with when it was: { startedAt, sets } or null. */
export function previousSession(workouts, exerciseId, beforeStartedAt = null) {
  let best = null;
  for (const w of visible(workouts)) {
    if (w.type !== 'workout' || !w.startedAt) continue;
    if (beforeStartedAt && w.startedAt >= beforeStartedAt) continue;
    const ex = (w.exercises || []).find((x) => x.exerciseId === exerciseId && (x.sets || []).length);
    if (ex && (!best || w.startedAt > best.startedAt)) best = { startedAt: w.startedAt, sets: ex.sets };
  }
  return best;
}

/**
 * What an empty set suggests: the previous session's values, unless the routine's targets were changed
 * after that session, in which case the targets win (the weight was raised on purpose).
 */
export function setHint(ex, set, session, prevSet) {
  if (!ex.targetsAt || !session || ex.targetsAt <= session.startedAt) return prevSet;
  const t = set.target || emptyTarget();
  const p = prevSet || emptyTarget();
  return { kg: t.kg ?? p.kg, reps: t.reps ?? p.reps, seconds: t.seconds ?? p.seconds };
}

/** Turns a draft into the diary entry: only ticked sets, empty exercises dropped. Null if nothing was done. */
export function finishWorkout(draft, now = new Date()) {
  const t = when(now);
  const exercises = [];
  for (const ex of draft.exercises || []) {
    const sets = (ex.sets || []).filter((s) => s.done).map((s) => cleanSet(s, ex.kind, { fillZero: true }));
    if (!sets.length) continue;
    exercises.push({
      exerciseId: ex.exerciseId, name: ex.name, muscle: ex.muscle, kind: ex.kind,
      restSec: Math.max(0, Math.round(Number(ex.restSec) || 0)), note: String(ex.note || '').trim(), sets,
    });
  }
  if (!exercises.length) return null;
  const iso = nowIso(t);
  return {
    id: draft.id, type: 'workout', date: draft.date,
    name: String(draft.name || '').trim() || 'Workout',
    routineId: draft.routineId || null,
    startedAt: draft.startedAt, endedAt: draft.endedAt || iso, note: String(draft.note || '').trim(),
    exercises,
    source: draft.source || 'app', createdAt: draft.createdAt || iso, updatedAt: iso,
  };
}

/**
 * Finish a draft and save it. The draft is cleared only when saving worked, so a full phone never
 * loses the workout. Returns { ok, entry, reason }; reason is 'empty' or 'storage' when not ok.
 */
export function commitWorkout(store, draft, now = new Date(), { clearDraft = true } = {}) {
  const entry = finishWorkout(draft, now);
  if (!entry) return { ok: false, entry: null, reason: 'empty' };
  if (!store.putEntries(entry.date, [entry])) return { ok: false, entry, reason: 'storage' };
  if (clearDraft) store.clearDraft('workout');
  return { ok: true, entry, reason: null };
}

/** A saved workout as an editable draft where every set counts as done. */
export function editableWorkout(entry) {
  return {
    ...entry,
    exercises: (entry.exercises || []).map((ex) => ({
      ...ex,
      sets: (ex.sets || []).map((s) => ({ ...s, done: true, target: emptyTarget() })),
    })),
  };
}

/**
 * Every set of a past workout being edited counts, ticked or not, so a correction can never be dropped.
 * Returns { draft, missing }; missing = { ei, si, field } is the first value to fill in or fix.
 */
export function completeAll(draft) {
  let missing = null;
  const exercises = draft.exercises.map((ex, ei) => ({
    ...ex,
    sets: ex.sets.map((set, si) => {
      const r = completeSet({ ...set, target: emptyTarget() }, ex.kind, null);
      if (r.missing && !missing) missing = { ei, si, field: r.missing };
      return r.set;
    }),
  }));
  return { draft: { ...draft, exercises }, missing };
}

/** Moves a workout to another local day (keeping its time of day) and sets its length in minutes. */
export function withDateAndDuration(draft, date, durationMin) {
  const start = new Date(draft.startedAt);
  const [y, m, d] = String(date).split('-').map(Number);
  // Same day: the start stays as it is, also when the phone is now in another time zone.
  const moved = date === draft.date ? start : new Date(y, m - 1, d, start.getHours(), start.getMinutes(), start.getSeconds());
  const minutes = Math.max(0, Math.round(Number(durationMin) || 0));
  return { ...draft, date, startedAt: nowIso(moved), endedAt: nowIso(new Date(moved.getTime() + minutes * 60000)) };
}

export function workoutStats(entry) {
  const start = new Date(entry.startedAt).getTime();
  const end = new Date(entry.endedAt).getTime();
  const durationMin = Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.round((end - start) / 60000)) : 0;
  let sets = 0;
  let volume = 0;
  for (const ex of entry.exercises || []) {
    for (const s of ex.sets || []) {
      if (s.type === 'warmup') continue;
      sets += 1;
      if (ex.kind === 'weight' || ex.kind === 'bodyweight') volume += (toNum(s.kg) || 0) * (toNum(s.reps) || 0);
    }
  }
  return { durationMin, sets, volume: round1(volume), exercises: (entry.exercises || []).length };
}

/** "45 min · 18 sets · 5,400 kg". */
export function statsLine(entry) {
  const s = workoutStats(entry);
  const parts = [`${s.durationMin} min`, `${s.sets} ${s.sets === 1 ? 'set' : 'sets'}`];
  if (s.volume > 0) parts.push(`${Math.round(s.volume).toLocaleString('en-GB')} kg`);
  return parts.join(' · ');
}

// ---------- rest timer ----------

/** Whole seconds left, never negative. Always from timestamps: iOS suspends timers when the app is hidden. */
export function restRemaining(restEndsAt, now = Date.now()) {
  const end = Number(restEndsAt);
  if (!Number.isFinite(end) || end <= 0) return 0;
  const left = Math.ceil((end - new Date(now).getTime()) / 1000);
  return Math.max(0, left);
}

/** True when the rest has just ended and is worth announcing (not when it ended long ago). */
export function restJustEnded(restEndsAt, now = Date.now(), graceMs = 3000) {
  const end = Number(restEndsAt);
  const t = new Date(now).getTime();
  return Number.isFinite(end) && end > 0 && t >= end && t - end <= graceMs;
}

// ---------- routines ----------

export function routineFromWorkout(entry, name, { now = nowIso(), id = newId() } = {}) {
  return {
    id, name: String(name).trim(),
    exercises: (entry.exercises || []).map((ex) => ({
      exerciseId: ex.exerciseId, name: ex.name, muscle: ex.muscle, kind: ex.kind,
      restSec: ex.restSec, note: ex.note || '',
      sets: (ex.sets || []).map((s) => cleanSet(s, ex.kind)),
    })),
    createdAt: now, updatedAt: now,
  };
}

/**
 * Routine as edited (loose text values) to the saved shape. `before` is the saved routine: an exercise
 * whose targets differ from it gets `targetsAt` = now (see setHint); renaming or reordering does not.
 */
export function cleanRoutine(routine, now = nowIso(), before = null) {
  return {
    ...routine,
    name: String(routine.name || '').trim(),
    exercises: routine.exercises.map((ex) => {
      const sets = ex.sets.map((s) => cleanSet(s, ex.kind));
      const text = JSON.stringify(sets);
      const same = ((before && before.exercises) || []).find((x) => x.exerciseId === ex.exerciseId && JSON.stringify(x.sets) === text);
      return {
        exerciseId: ex.exerciseId, name: ex.name, muscle: ex.muscle, kind: ex.kind,
        restSec: Math.max(0, Math.round(Number(ex.restSec) || 0)), note: String(ex.note || '').trim(),
        targetsAt: same ? same.targetsAt || null : now,
        sets,
      };
    }),
    createdAt: routine.createdAt || now,
    updatedAt: now,
  };
}

/** Field ids used by the routine editor, shared with validateRoutine. */
export const routineFieldId = (ei, si, field) => `e${ei}s${si}-${field}`;

/** Returns { fieldId: message }; keys are in screen order when read with routineErrorOrder. */
export function validateRoutine(routine) {
  const e = {};
  if (!String(routine.name || '').trim()) e.name = 'Give the routine a name.';
  if (!(routine.exercises || []).length) e.exercises = 'Add at least one exercise.';
  (routine.exercises || []).forEach((ex, ei) => {
    if (!(ex.sets || []).length) e[`e${ei}-addset`] = 'Add at least one set.';
    (ex.sets || []).forEach((s, si) => {
      const fields = ex.kind === 'time' ? ['seconds'] : ex.kind === 'bodyweight' ? ['kg', 'reps'] : ['kg', 'reps'];
      for (const f of fields) {
        const raw = s[f];
        if (raw === null || raw === undefined || String(raw).trim() === '') continue;
        if (fieldValue(f, raw) === null) e[routineFieldId(ei, si, f)] = f === 'seconds' ? 'Use seconds (90) or minutes:seconds (1:30).' : 'Enter a number, or leave empty.';
      }
    });
  });
  return e;
}

export function routineErrorOrder(routine) {
  const ids = ['name', 'exercises'];
  (routine.exercises || []).forEach((ex, ei) => {
    ids.push(`e${ei}-addset`);
    (ex.sets || []).forEach((_, si) => ['kg', 'reps', 'seconds'].forEach((f) => ids.push(routineFieldId(ei, si, f))));
  });
  return ids;
}

/** "Bench Press, Squat +2 more". */
export function exerciseSummary(routine, max = 3) {
  const names = (routine.exercises || []).map((x) => x.name);
  if (!names.length) return 'No exercises yet';
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} +${names.length - max} more` : shown;
}
