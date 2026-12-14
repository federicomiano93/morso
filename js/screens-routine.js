// Routine editor: name, exercises with target sets, rest and notes. Works on a copy kept in the
// screen's params, so it survives a trip to the exercise picker; nothing is saved until Save.

import { newId, nowIso, tombstone, visible } from './model.js';
import { cleanRoutine, exerciseItem, routineErrorOrder, validateRoutine } from './workout.js';
import { exerciseList } from './workout-card.js';
import { confirmDialog, h, toast } from './ui.js';
import { SCREENS, app, field, finishToHome, go, header, render, showErrors, store } from './shell.js';

SCREENS.routine = (params) => {
  const existing = params.id ? visible(store.getLibrary().routines).find((r) => r.id === params.id) : null;
  if (params.id && !existing) {
    queueMicrotask(() => { app.stack.pop(); render(); });
    return h('div', { class: 'screen' });
  }
  if (!params.work) {
    // Deep copy: edits must never touch the saved routine until Save.
    const draft = existing ? JSON.parse(JSON.stringify(existing)) : { id: newId(), name: '', exercises: [] };
    params.work = { draft, initial: JSON.stringify(draft) };
  }
  const work = params.work;
  const isNew = !existing;
  app.guard = () => JSON.stringify(work.draft) !== work.initial;

  const nameInput = h('input', {
    id: 'name', type: 'text', autocomplete: 'off', maxlength: '60', placeholder: 'e.g. Push day', value: work.draft.name,
    onInput: (ev) => { work.draft = { ...work.draft, name: ev.target.value }; },
  });
  const list = exerciseList({
    mode: 'routine',
    get: () => work.draft,
    update: (fn) => { work.draft = fn(work.draft); },
    prev: () => null,
  });
  const summary = h('p', { class: 'error', id: 'routine-err', role: 'alert' });

  async function save() {
    const errors = validateRoutine(work.draft);
    const order = routineErrorOrder(work.draft);
    summary.textContent = '';
    const first = order.find((id) => errors[id]);
    // Set targets sit in a table with no room for a message each: one line says what is wrong.
    if (first && /^e\d+s\d+-/.test(first)) summary.textContent = errors[first];
    if (!showErrors(errors, order)) return;
    if (!isNew && !(await confirmDialog({ title: 'Save changes to this routine?', message: 'Workouts you already did are not changed.', confirmLabel: 'Save' }))) return;
    const rec = cleanRoutine(work.draft, nowIso(), existing);
    if (!store.putRecord('routines', rec)) return toast('This phone has no room left to save. Nothing was changed.');
    app.guard = null;
    toast('Routine saved.');
    finishToHome('workouts');
  }

  async function remove() {
    if (!(await confirmDialog({ title: `Delete “${existing.name}”?`, message: 'Workouts you already did are not changed.', confirmLabel: 'Delete', danger: true }))) return;
    if (!store.putRecord('routines', tombstone(existing))) return toast('This phone has no room left to save. Nothing was changed.');
    app.guard = null;
    toast('Routine deleted.');
    finishToHome('workouts');
  }

  const addExercise = () => go('picker', {
    onPick: (ex) => { work.draft = { ...work.draft, exercises: [...work.draft.exercises, exerciseItem(ex)] }; },
  });

  return h('div', { class: 'screen' },
    header(isNew ? 'New routine' : 'Edit routine'),
    h('div', {},
      field({ id: 'name', label: 'Name', control: nameInput }),
      h('h2', {}, 'Exercises'),
      h('p', { class: 'hint' }, 'The numbers are targets. After you change them they show as hints in the next workout; from then on the hints are what you did last time.'),
      list.el,
      h('button', { type: 'button', class: 'btn wide', id: 'exercises', 'data-key': 'add-exercise', onClick: addExercise }, '+ Add exercise'),
      h('p', { class: 'error', id: 'exercises-err', role: 'alert' }),
      summary,
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn primary wide', onClick: save }, 'Save routine'),
        !isNew ? h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': `Delete ${existing.name}`, onClick: remove }, '🗑') : null,
      ),
    ),
  );
};
