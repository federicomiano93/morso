// Workout screens: the Workouts tab, the workout being done (with rest timer and wake lock), the editor
// of a past workout and its detail page. The pure logic lives in workout.js.

import { isValidDate, tombstone, toNum, visible } from './model.js';
import {
  commitWorkout, completeAll, doneCount, editableWorkout, exerciseItem, exerciseSummary, finishWorkout, formatElapsed, formatSet, formatTime,
  previousSession, restJustEnded, restRemaining, routineFieldId, routineFromWorkout, setName, startWorkout, statsLine, undoneCount, withDateAndDuration,
  muscleLabel,
} from './workout.js';
import { newRecords } from './progress.js';
import { newRecordSummary } from './progress-text.js';
import { exerciseList } from './workout-card.js';
import { confirmDialog, fill, h, promptDialog, toast } from './ui.js';
import { SCREENS, app, dateLabel, field, finishToHome, go, header, onLeave, openIn, render, showErrors, store } from './shell.js';

const NO_ROOM = 'This phone has no room left to save. Nothing was changed.';
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const newestFirst = (a, b) => (b.startedAt || '').localeCompare(a.startedAt || '');

// ---------- sound (WebAudio) ----------
// iOS only lets a page make sound after a tap, so the context is created/resumed inside the tick tap.

let audioCtx = null;
function primeAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    // iOS also has an "interrupted" state, after a call or a lock.
    if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
  } catch { /* no sound is fine: the bar and the toast still say it */ }
}
function beep() {
  if (!audioCtx) return;
  try {
    const t0 = audioCtx.currentTime;
    for (const offset of [0, 0.28]) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.25, t0 + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + offset + 0.2);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.22);
    }
  } catch { /* ignore */ }
}

// ---------- a rest that ends while another screen is open ----------

let restWatch = null;
/** The workout screen counts the rest down itself; when it is left, this still says when the rest is over. */
function watchRest(end) {
  clearTimeout(restWatch);
  if (!end || restRemaining(end, Date.now()) <= 0) return;
  restWatch = setTimeout(() => {
    const draft = store.getDraft('workout');
    if (!draft || draft.restEndsAt !== end) return;
    store.saveDraft('workout', { ...draft, restEndsAt: null }, { keep: true });
    // Late because the phone slept: stay quiet, as the workout screen does.
    if (Date.now() - end > 2500) return;
    beep();
    toast('Rest over');
  }, end - Date.now());
}

// ---------- starting a workout ----------

/** Starts a workout (empty, from a routine, or again from a past one). Never overwrites one in progress. */
export async function beginWorkout({ routine = null, fromEntry = null } = {}) {
  if (store.getDraft('workout')) {
    const resume = await confirmDialog({
      title: 'A workout is already in progress',
      message: 'Resume it, or finish or discard it first. It has not been replaced.',
      confirmLabel: 'Resume',
      cancelLabel: 'Not now',
    });
    if (resume) openIn('workouts', 'workout');
    return;
  }
  let draft;
  if (fromEntry) draft = { ...startWorkout({ routine: routineFromWorkout(fromEntry, fromEntry.name) }), routineId: fromEntry.routineId || null };
  else draft = startWorkout({ routine });
  if (!store.saveDraft('workout', draft)) return toast('This phone has no room left to start a workout.');
  openIn('workouts', 'workout');
}

// ---------- WORKOUTS tab ----------

SCREENS.workouts = () => {
  const draft = store.getDraft('workout');
  const lib = store.getLibrary();
  const routines = visible(lib.routines).sort((a, b) => a.name.localeCompare(b.name));
  const past = store.listEntries('workout').sort(newestFirst);
  let shown = 20;
  const recent = h('div', { id: 'recent' });

  function drawRecent() {
    fill(recent,
      past.length
        ? [
          h('ul', { class: 'list' }, past.slice(0, shown).map((w) =>
            h('li', {}, h('button', { type: 'button', class: 'row recent-row', onClick: () => go('workoutDetail', { id: w.id, date: w.date }) },
              h('span', { class: 'row-name' }, w.name),
              h('span', { class: 'row-meta' }, `${dateLabel(w.date)} · ${statsLine(w)}`))))),
          past.length > shown ? h('button', { type: 'button', class: 'btn wide more', onClick: () => { shown += 20; drawRecent(); } }, 'Show more') : null,
        ]
        : h('p', { class: 'empty' }, 'No workouts yet. They appear here when you finish one.'));
  }
  drawRecent();

  return h('div', { class: 'screen' },
    h('header', { class: 'bar' },
      h('h1', {}, 'Workouts'),
      h('div', { class: 'bar-actions' }, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Settings', onClick: () => go('settings') }, '⚙')),
    ),
    draft
      ? h('section', { class: 'card resume-card', 'aria-label': 'Workout in progress' },
        h('h2', {}, draft.name || 'Workout'),
        h('p', { class: 'sub' }, `In progress · started ${formatElapsed(draft.startedAt)} ago`),
        h('button', { type: 'button', class: 'btn primary wide', onClick: () => openIn('workouts', 'workout') }, 'Resume workout'))
      : h('button', { type: 'button', class: 'btn primary wide', onClick: () => beginWorkout() }, 'Start empty workout'),
    h('section', { class: 'block', 'aria-labelledby': 'routines-h' },
      h('h2', { id: 'routines-h' }, 'Routines'),
      routines.length
        ? h('ul', { class: 'list' }, routines.map((r) =>
          h('li', { class: 'routine-item' },
            h('span', { class: 'row-name' }, r.name),
            h('span', { class: 'row-meta' }, exerciseSummary(r)),
            h('div', { class: 'row-actions' },
              h('button', { type: 'button', class: 'btn small primary', 'aria-label': `Start ${r.name}`, onClick: () => beginWorkout({ routine: r }) }, 'Start'),
              h('button', { type: 'button', class: 'btn small', 'aria-label': `Edit ${r.name}`, onClick: () => go('routine', { id: r.id }) }, 'Edit')))))
        : h('p', { class: 'empty' }, 'No routines yet. A routine is a workout you repeat.'),
      h('button', { type: 'button', class: 'btn wide', onClick: () => go('routine', { id: null }) }, '+ New routine')),
    h('section', { class: 'block', 'aria-labelledby': 'recent-h' }, h('h2', { id: 'recent-h' }, 'Recent workouts'), recent),
    h('nav', { class: 'footer-links', 'aria-label': 'More' },
      h('button', { type: 'button', class: 'btn', onClick: () => go('exercises') }, 'My exercises')),
  );
};

// ---------- the workout screen: live (being done) or edit (a past one) ----------

SCREENS.workout = (params) => {
  const edit = params.mode === 'edit';
  let work;
  if (edit) {
    if (!params.work) {
      const original = visible(store.getDay(params.date).entries).find((e) => e.id === params.id);
      if (original) {
        const draft = editableWorkout(JSON.parse(JSON.stringify(original)));
        const minutes = Math.max(0, Math.round((new Date(original.endedAt) - new Date(original.startedAt)) / 60000));
        params.work = { original, state: { draft }, date: original.date, duration: String(minutes) };
        params.work.initial = JSON.stringify([draft, params.work.date, params.work.duration]);
      }
    }
    work = params.work;
  } else {
    const draft = store.getDraft('workout');
    if (draft) work = { state: { draft }, live: true };
  }
  if (!work) {
    queueMicrotask(() => (edit ? (app.stack.pop(), render()) : finishToHome('workouts')));
    return h('div', { class: 'screen' });
  }
  const { state } = work;
  const history = store.listEntries('workout').filter((w) => w.id !== state.draft.id);
  const prevCache = new Map();
  const prev = (exerciseId) => {
    if (!prevCache.has(exerciseId)) prevCache.set(exerciseId, previousSession(history, exerciseId, state.draft.startedAt));
    return prevCache.get(exerciseId);
  };

  let warned = false;
  const update = (fn) => {
    state.draft = fn(state.draft);
    if (edit) return;
    if (!store.saveDraft('workout', state.draft, { keep: true }) && !warned) {
      warned = true;
      toast('This phone has no room left to save. Free some space, or this workout may be lost if you close the app.', { ms: 9000 });
    }
  };
  if (edit) app.guard = () => JSON.stringify([state.draft, work.date, work.duration]) !== work.initial;

  // ----- rest timer (live only) -----
  const announce = h('p', { class: 'visually-hidden', 'aria-live': 'polite', role: 'status' });
  const restValue = h('span', {});
  const restTime = h('div', { class: 'rest-time', role: 'timer' }, h('span', { class: 'visually-hidden' }, 'Rest: '), restValue);
  const restBar = h('div', { class: 'rest-bar', hidden: true },
    restTime,
    h('button', { type: 'button', class: 'rest-btn', 'aria-label': 'Take 15 seconds off the rest', onClick: () => adjustRest(-15000) }, '−15 s'),
    h('button', { type: 'button', class: 'rest-btn', 'aria-label': 'Add 15 seconds to the rest', onClick: () => adjustRest(15000) }, '+15 s'),
    h('button', { type: 'button', class: 'rest-btn', onClick: () => endRest(false) }, 'Skip'),
  );
  const elapsed = h('strong', { id: 'elapsed' }, edit ? '' : formatElapsed(state.draft.startedAt));
  let lastSeen = 0;

  function showRest(left) {
    restBar.hidden = left <= 0;
    document.body.classList.toggle('has-rest', left > 0);
    if (left > 0) restValue.textContent = formatTime(left);
  }
  function endRest(beepNow) {
    update((d) => ({ ...d, restEndsAt: null }));
    showRest(0);
    if (beepNow) {
      beep();
      toast('Rest over');
      announce.textContent = 'Rest over';
    }
  }
  function tick() {
    const now = Date.now();
    elapsed.textContent = formatElapsed(state.draft.startedAt, now);
    const end = state.draft.restEndsAt;
    if (!end) return showRest(0);
    const left = restRemaining(end, now);
    if (left > 0) {
      lastSeen = now;
      return showRest(left);
    }
    // Sound only if the end was seen coming; reopening the app long after must stay quiet.
    endRest(restJustEnded(end, now) && now - lastSeen <= 2500);
  }
  function startRest(seconds) {
    update((d) => ({ ...d, restEndsAt: Date.now() + seconds * 1000 }));
    announce.textContent = `Rest started, ${formatTime(seconds)}`;
    lastSeen = Date.now();
    tick();
  }
  function adjustRest(ms) {
    const end = state.draft.restEndsAt;
    if (!end) return;
    if (end + ms - Date.now() <= 0) return endRest(false);
    update((d) => ({ ...d, restEndsAt: end + ms }));
    tick();
  }

  // ----- wake lock (live only) -----
  let sentinel = null;
  let left = false;
  async function wake() {
    if (!('wakeLock' in navigator)) return;
    if (document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (left) lock.release().catch(() => {}); // the screen was closed while asking
      else sentinel = lock;
    } catch { /* refused (e.g. low battery): the workout carries on */ }
  }
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    wake();
    tick();
  };
  if (!edit) {
    clearTimeout(restWatch);
    const timer = setInterval(tick, 250);
    document.addEventListener('visibilitychange', onVisible);
    wake();
    queueMicrotask(tick);
    onLeave(() => {
      left = true;
      clearInterval(timer);
      const current = store.getDraft('workout'); // null once finished or discarded
      if (current) watchRest(current.restEndsAt);
      document.removeEventListener('visibilitychange', onVisible);
      document.body.classList.remove('has-rest');
      if (sentinel) sentinel.release().catch(() => {});
      sentinel = null;
    });
  }

  // ----- the cards -----
  const ctx = {
    mode: edit ? 'edit' : 'live',
    get: () => state.draft,
    update,
    prev,
    onSetDone: edit ? null : (ex) => {
      primeAudio(); // inside the tap, or iOS keeps the sound locked
      if (ex.restSec > 0) startRest(ex.restSec);
    },
  };
  const list = exerciseList(ctx);

  const addExercise = () => go('picker', {
    onPick: (ex) => update((d) => ({ ...d, exercises: [...d.exercises, exerciseItem(ex)] })),
  });

  // ----- fields -----
  const nameInput = h('input', {
    id: 'wname', type: 'text', autocomplete: 'off', maxlength: '60', value: state.draft.name,
    onInput: (ev) => update((d) => ({ ...d, name: ev.target.value })),
  });
  const noteInput = h('input', {
    id: 'wnote', type: 'text', autocomplete: 'off', maxlength: '300', placeholder: 'Optional', value: state.draft.note || '',
    onInput: (ev) => update((d) => ({ ...d, note: ev.target.value })),
  });
  const dateInput = edit ? h('input', { id: 'wdate', type: 'date', value: work.date, onInput: (ev) => { work.date = ev.target.value; } }) : null;
  const durInput = edit ? h('input', {
    id: 'wdur', type: 'text', inputmode: 'numeric', autocomplete: 'off', value: work.duration,
    onInput: (ev) => { work.duration = ev.target.value; },
  }) : null;

  // ----- finishing -----
  async function finishLive() {
    const done = doneCount(state.draft);
    const undone = undoneCount(state.draft);
    if (!done) return toast('Nothing is ticked yet, so there is nothing to save. Tick a set, or discard the workout.', { ms: 7000 });
    const message = `${plural(done, 'set')} done.${undone ? ` ${plural(undone, 'unticked set')} will be dropped.` : ''}`;
    if (!(await confirmDialog({ title: 'Finish workout?', message, confirmLabel: 'Finish' }))) return;
    const r = commitWorkout(store, state.draft, new Date());
    if (!r.ok) return toast(r.reason === 'storage' ? 'This phone has no room left to save. Your workout is still here: free some space and finish again.' : 'Nothing is ticked yet, so there is nothing to save.', { ms: 8000 });
    const found = newRecordSummary(newRecords(r.entry, store.listEntries('workout')), r.entry);
    toast(`Workout saved: ${plural(done, 'set')} done.${found ? ` ${found}` : ''}`, { ms: found ? 10000 : 4500 });
    finishToHome('workouts');
  }

  async function discard() {
    if (!(await confirmDialog({ title: 'Discard this workout?', message: 'Everything you logged in it will be lost.', confirmLabel: 'Discard', danger: true }))) return;
    store.clearDraft('workout');
    toast('Workout discarded.');
    finishToHome('workouts');
  }

  async function saveEdit() {
    const errors = {};
    const minutes = toNum(work.duration);
    if (!isValidDate(work.date)) errors.wdate = 'Choose a valid date.';
    if (minutes === null) errors.wdur = 'Enter the length in minutes.';
    if (!showErrors(errors, ['wdate', 'wdur'])) return;
    const { draft: complete, missing } = completeAll(state.draft);
    if (missing) {
      const cell = document.getElementById(routineFieldId(missing.ei, missing.si, missing.field));
      cell?.setAttribute('aria-invalid', 'true');
      cell?.focus({ preventScroll: true });
      cell?.scrollIntoView({ block: 'center' });
      return toast(`Fill in ${setName(complete.exercises[missing.ei].sets, missing.si)} of ${complete.exercises[missing.ei].name}, or remove it.`, { ms: 7000 });
    }
    const moved = withDateAndDuration(complete, work.date, minutes);
    const entry = finishWorkout(moved, new Date());
    if (!entry) return toast('A workout needs at least one set. To remove it altogether, delete it instead.', { ms: 7000 });
    if (!(await confirmDialog({ title: 'Save changes?', message: 'The workout is replaced with this version.', confirmLabel: 'Save' }))) return;
    if (!store.moveEntry(work.original, entry)) return toast(NO_ROOM);
    app.guard = null;
    toast('Workout saved.');
    finishToHome('workouts');
  }

  return h('div', { class: 'screen' },
    header(edit ? 'Edit workout' : 'Workout'),
    edit ? null : h('p', { class: 'workout-stats' }, h('span', {}, 'Elapsed'), elapsed),
    field({ id: 'wname', label: 'Name', control: nameInput }),
    edit
      ? h('div', { class: 'ex-meta' },
        field({ id: 'wdate', label: 'Date', control: dateInput }),
        field({ id: 'wdur', label: 'Length (minutes)', control: durInput }))
      : null,
    field({ id: 'wnote', label: 'Note', control: noteInput }),
    list.el,
    h('button', { type: 'button', class: 'btn wide', id: 'add-exercise', 'data-key': 'add-exercise', onClick: addExercise }, '+ Add exercise'),
    edit
      ? h('button', { type: 'button', class: 'btn primary wide finish-row', onClick: saveEdit }, 'Save changes')
      : [
        h('button', { type: 'button', class: 'btn primary wide finish-row', onClick: finishLive }, 'Finish workout'),
        h('button', { type: 'button', class: 'discard', onClick: discard }, 'Discard workout'),
        // Always shown: some iPhones accept the request to stay awake and lock all the same.
        h('p', { class: 'hint' }, 'The timer cannot sound while the phone is locked, and the silent switch may mute it.'),
      ],
    edit ? null : [announce, restBar],
  );
};

// ---------- past workout detail ----------

SCREENS.workoutDetail = ({ id, date }) => {
  const entry = visible(store.getDay(date).entries).find((e) => e.id === id);
  if (!entry) {
    queueMicrotask(() => { app.stack.pop(); render(); });
    return h('div', { class: 'screen' });
  }
  // Exercises where this workout beat everything done before it.
  const recordIds = new Set(newRecords(entry, store.listEntries('workout')).map((r) => r.exerciseId));
  const time = new Date(entry.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  async function saveAsRoutine() {
    const name = await promptDialog({ title: 'Save as routine', label: 'Name for this routine', value: entry.name, confirmLabel: 'Save routine' });
    if (!name) return;
    if (!store.putRecord('routines', routineFromWorkout(entry, name))) return toast(NO_ROOM);
    toast(`Saved routine “${name}”. Find it under Workouts.`);
  }

  async function remove() {
    if (!(await confirmDialog({ title: `Delete “${entry.name}”?`, message: 'It is removed from your history.', confirmLabel: 'Delete', danger: true }))) return;
    if (!store.putEntries(date, [tombstone(entry)])) return toast(NO_ROOM);
    toast('Workout deleted.');
    finishToHome('workouts');
  }

  const setItem = (ex, s, i) => {
    const normalBefore = ex.sets.slice(0, i).filter((x) => x.type !== 'warmup').length;
    const warm = s.type === 'warmup';
    return h('li', {},
      h('span', { class: `set-no${warm ? ' warm' : ''}` }, warm ? 'W' : String(normalBefore + 1)),
      h('span', {}, h('span', { class: 'visually-hidden' }, warm ? 'Warm-up set: ' : `Set ${normalBefore + 1}: `), formatSet(s, ex.kind)));
  };

  return h('div', { class: 'screen' },
    header(entry.name, { home: true }),
    h('p', { class: 'sub' }, `${dateLabel(date)}, ${time} · ${statsLine(entry)}`),
    entry.note ? h('p', {}, entry.note) : null,
    entry.exercises.map((ex) =>
      h('section', { class: 'card ex-detail', 'aria-label': ex.name },
        h('h2', {}, ex.name, recordIds.has(ex.exerciseId) ? [' ', h('span', { class: 'badge record' }, 'Record')] : null),
        h('p', { class: 'hint' }, [muscleLabel(ex.muscle), ex.note].filter(Boolean).join(' · ')),
        h('ol', {}, ex.sets.map((s, i) => setItem(ex, s, i))))),
    h('div', { class: 'tools-row' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => beginWorkout({ fromEntry: entry }) }, 'Do it again'),
      h('button', { type: 'button', class: 'btn', onClick: () => go('workout', { mode: 'edit', id: entry.id, date }) }, 'Edit'),
      h('button', { type: 'button', class: 'btn', onClick: saveAsRoutine }, 'Save as routine')),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': `Delete ${entry.name}`, onClick: remove }, '🗑')),
  );
};
