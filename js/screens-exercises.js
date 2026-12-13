// Exercise screens: the picker used by workouts and routines, the own-exercise form and the "My exercises" list.

import { nowIso, tombstone, visible } from './model.js';
import { KINDS, MUSCLES, allExercises, isOwnExercise, kindLabel, muscleLabel, newExerciseRecord, recentExerciseIds, searchExercises, validateExercise } from './workout.js';
import { confirmDialog, fill, h, toast } from './ui.js';
import { SCREENS, app, field, go, header, render, selectEl, showErrors, store } from './shell.js';

const MAX_SHOWN = 50;
const byName = (a, b) => a.name.localeCompare(b.name);
const MUSCLE_OPTIONS = MUSCLES.map((m) => [m.id, m.label]);
const KIND_OPTIONS = KINDS.map((k) => [k.id, k.label]);

function exerciseRow(ex, onClick) {
  const own = isOwnExercise(ex);
  return h('li', {},
    h('button', { type: 'button', class: 'row', onClick: () => onClick(ex) },
      h('span', { class: 'row-main' }, h('span', { class: 'row-name' }, ex.name), own ? h('span', { class: 'badge' }, 'mine') : null),
      h('span', { class: 'row-meta' }, [muscleLabel(ex.muscle), ex.equipment, kindLabel(ex.kind).split(' (')[0]].filter(Boolean).join(' · ')),
    ),
  );
}

// ---------- picker ----------

SCREENS.picker = ({ onPick }) => {
  let catalogue = null; // loaded on demand so the diary screens stay light
  let query = '';
  let muscle = '';
  const results = h('div', { id: 'pick-results', 'aria-live': 'polite' });
  const recentIds = recentExerciseIds(store.listEntries('workout'));

  function choose(ex) {
    onPick(ex);
    app.stack.pop();
    render();
  }

  function draw() {
    if (catalogue === null) return fill(results, h('p', { class: 'empty' }, 'Loading exercises…'));
    const own = visible(store.getLibrary().exercises);
    const all = allExercises(own, catalogue).filter((e) => !muscle || e.muscle === muscle);
    const section = (title, list, note) => (list.length
      ? h('section', { class: 'block' }, h('h2', {}, title), h('ul', { class: 'list' }, list.slice(0, MAX_SHOWN).map((e) => exerciseRow(e, choose))), note || null)
      : null);
    const refine = (n) => (n > MAX_SHOWN ? h('p', { class: 'hint' }, `Showing ${MAX_SHOWN} of ${n}. Refine your search to see the rest.`) : null);

    if (query.trim()) {
      const found = searchExercises(all, query);
      return fill(results,
        found.length ? h('ul', { class: 'list' }, found.slice(0, MAX_SHOWN).map((e) => exerciseRow(e, choose))) : h('p', { class: 'empty' }, 'No exercise matches. You can create it with “+ New exercise”.'),
        refine(found.length),
      );
    }
    const recent = recentIds.map((id) => all.find((e) => e.id === id)).filter(Boolean);
    const mine = all.filter(isOwnExercise).sort(byName);
    const rest = all.filter((e) => !isOwnExercise(e)).sort(byName);
    fill(results,
      section('Recent', recent),
      section('My exercises', mine),
      section(muscle ? `${muscleLabel(muscle)} exercises` : 'All exercises', rest, refine(rest.length)),
      !recent.length && !mine.length && !rest.length ? h('p', { class: 'empty' }, 'No exercises for this muscle yet.') : null,
    );
  }

  import('./exercise-catalogue.js')
    .then((m) => { catalogue = m.CATALOGUE; draw(); })
    .catch(() => { catalogue = []; draw(); toast('The exercise catalogue could not be loaded. Your own exercises still work.'); });
  draw();

  const muscleSel = selectEl('pmuscle', MUSCLE_OPTIONS, '', 'All muscles');
  muscleSel.addEventListener('change', () => { muscle = muscleSel.value; draw(); });

  return h('div', { class: 'screen' },
    header('Add exercise'),
    h('div', { class: 'field' },
      h('label', { for: 'pq', class: 'visually-hidden' }, 'Search exercises'),
      h('input', { id: 'pq', type: 'search', placeholder: 'Search exercises', autocomplete: 'off', autocapitalize: 'none', onInput: (ev) => { query = ev.target.value; draw(); } }),
    ),
    h('div', { class: 'pick-filters' }, field({ id: 'pmuscle', label: 'Muscle', control: muscleSel })),
    h('button', {
      type: 'button', class: 'btn wide',
      onClick: () => go('exercise', { exercise: null, name: query.trim(), onSaved: (rec) => { app.stack.pop(); choose(rec); } }),
    }, '+ New exercise'),
    results,
  );
};

// ---------- own exercise form ----------

SCREENS.exercise = ({ exercise, name = '', onSaved }) => {
  const isNew = !exercise;
  const base = exercise || { name, muscle: '', equipment: '', kind: '' };

  const ctl = {
    name: h('input', { id: 'xname', type: 'text', autocomplete: 'off', placeholder: 'e.g. Landmine press', value: base.name }),
    muscle: selectEl('xmuscle', MUSCLE_OPTIONS, base.muscle, 'Choose the main muscle…'),
    equipment: h('input', { id: 'xequipment', type: 'text', autocomplete: 'off', placeholder: 'e.g. barbell, optional', value: base.equipment || '' }),
    kind: selectEl('xkind', KIND_OPTIONS, base.kind, 'Choose what a set records…'),
  };
  const read = () => ({ name: ctl.name.value.trim(), muscle: ctl.muscle.value, equipment: ctl.equipment.value.trim(), kind: ctl.kind.value });
  const snapshot = () => JSON.stringify(read());
  const initial = snapshot();
  app.guard = () => snapshot() !== initial;

  async function save() {
    const draft = read();
    const errors = validateExercise(draft);
    const mapped = { xname: errors.name, xmuscle: errors.muscle, xkind: errors.kind };
    if (!showErrors(mapped, ['xname', 'xmuscle', 'xkind'])) return;
    if (!isNew && !(await confirmDialog({ title: 'Save changes to this exercise?', message: 'Past workouts keep the name they were logged with.', confirmLabel: 'Save' }))) return;
    const rec = isNew
      ? newExerciseRecord(draft)
      : { ...exercise, ...draft, updatedAt: nowIso() };
    if (!store.putRecord('exercises', rec)) return toast('This phone has no room left to save. Nothing was changed.');
    app.guard = null;
    toast('Exercise saved.');
    onSaved(rec);
  }

  async function remove() {
    if (!(await confirmDialog({ title: `Delete “${exercise.name}”?`, message: 'It leaves your exercise list. Past workouts and routines keep their copy of the name.', confirmLabel: 'Delete', danger: true }))) return;
    if (!store.putRecord('exercises', tombstone(exercise))) return toast('This phone has no room left to save. Nothing was changed.');
    app.guard = null;
    toast('Exercise deleted.');
    app.stack.pop();
    render();
  }

  return h('div', { class: 'screen' },
    header(isNew ? 'New exercise' : 'Edit exercise'),
    h('form', { novalidate: true, onSubmit: (ev) => { ev.preventDefault(); save(); } },
      field({ id: 'xname', label: 'Name', control: ctl.name }),
      field({ id: 'xmuscle', label: 'Main muscle', control: ctl.muscle }),
      field({ id: 'xequipment', label: 'Equipment (optional)', control: ctl.equipment }),
      field({ id: 'xkind', label: 'What a set records', control: ctl.kind, hint: 'Weight and reps for lifts; bodyweight reps for push-ups (you can add weight); time for planks and cardio.' }),
      h('div', { class: 'form-actions' },
        h('button', { type: 'submit', class: 'btn primary wide' }, 'Save exercise'),
        !isNew ? h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': `Delete ${exercise.name}`, onClick: remove }, '🗑') : null,
      ),
    ),
  );
};

// ---------- my exercises ----------

SCREENS.exercises = () => {
  const own = visible(store.getLibrary().exercises).sort(byName);
  const afterSave = () => { app.stack.pop(); render(); };
  return h('div', { class: 'screen' },
    header('My exercises', { home: true }),
    h('p', { class: 'sub' }, 'Exercises you created. The built-in catalogue appears when you add an exercise to a workout.'),
    h('button', { type: 'button', class: 'btn wide', onClick: () => go('exercise', { exercise: null, onSaved: afterSave }) }, '+ New exercise'),
    own.length
      ? h('ul', { class: 'list' }, own.map((e) => exerciseRow(e, (ex) => go('exercise', { exercise: ex, onSaved: afterSave }))))
      : h('p', { class: 'empty' }, 'Nothing yet.'),
  );
};
