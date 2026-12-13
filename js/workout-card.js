// One exercise card, shared by the live workout, the editor of a past workout and the routine editor.
// Typing never re-renders anything; ticking, adding or removing a set re-renders only this card, so
// the keyboard and focus do not jump.
//
// ctx = {
//   mode: 'live' | 'edit' | 'routine',
//   get(): the draft/routine being edited (has .exercises),
//   update(fn): replaces it with fn(old) and saves it where it belongs,
//   prev(exerciseId): the previous session's sets for that exercise, or null,
//   redrawAll(focusKey?): re-render every card (order changed, exercise added/removed),
//   onSetDone?(exercise): called after a set was ticked (the live screen starts the rest timer),
// }

import { confirmDialog, fill, h, toast } from './ui.js';
import { selectEl } from './shell.js';
import {
  REST_OPTIONS, formatRest, formatSet, formatTime, inputText, matchPrevious, moveItem, nextSet, numText, patchExercise,
  patchSet, removeAt, routineFieldId, completeSet, fieldValue,
} from './workout.js';

const FIELD_NAMES = { kg: 'weight', reps: 'reps', seconds: 'time' };

function placeholderText(field, set, prev) {
  const v = fieldValue(field, prev && prev[field] !== null && prev[field] !== undefined ? prev[field] : set.target && set.target[field]);
  if (v === null) return '';
  return field === 'seconds' ? formatTime(v) : numText(v);
}

export function exerciseCard(ctx, ei) {
  const card = h('section', { class: 'ex-card' });
  const routine = ctx.mode === 'routine';

  function draw(focusKey = null, invalid = null) {
    const draft = ctx.get();
    const ex = draft.exercises[ei];
    if (!ex) return;
    const prevSets = routine ? null : ctx.prev(ex.exerciseId);
    const last = draft.exercises.length - 1;

    card.setAttribute('aria-label', ex.name);
    const rest = REST_OPTIONS.includes(ex.restSec) ? REST_OPTIONS : [...REST_OPTIONS, ex.restSec].sort((a, b) => a - b);

    const tools = h('div', { class: 'ex-tools' },
      h('button', { type: 'button', class: 'icon-btn', 'data-key': `ex${ei}-up`, 'aria-label': `Move ${ex.name} up`, disabled: ei === 0, onClick: () => move(-1) }, '↑'),
      h('button', { type: 'button', class: 'icon-btn', 'data-key': `ex${ei}-down`, 'aria-label': `Move ${ex.name} down`, disabled: ei === last, onClick: () => move(1) }, '↓'),
      h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': `Remove ${ex.name}`, onClick: removeExercise }, '✕'),
    );

    const note = h('input', {
      id: `ex${ei}-note`, type: 'text', autocomplete: 'off', placeholder: 'Optional', value: ex.note || '', maxlength: '200',
      onInput: (ev) => ctx.update((d) => patchExercise(d, ei, { note: ev.target.value })),
    });
    const restSel = selectEl(`ex${ei}-rest`, rest.map((s) => [String(s), formatRest(s)]), String(ex.restSec));
    restSel.addEventListener('change', () => ctx.update((d) => patchExercise(d, ei, { restSec: Number(restSel.value) })));

    const head = (text) => h('span', {}, text);
    const kgHead = ex.kind === 'bodyweight' ? '+kg' : 'kg';
    const header = h('div', { class: 'set-head', 'aria-hidden': 'true' },
      head('Set'),
      routine ? null : head('Previous'),
      ex.kind === 'time' ? head('Time') : [head(kgHead), head('Reps')],
      routine ? null : head('✓'),
    );

    const rows = ex.sets.map((set, si) => setRow(ex, set, si, prevSets, invalid));

    fill(card,
      h('div', { class: 'ex-head' }, h('h2', {}, ex.name), tools),
      h('div', { class: 'ex-meta' },
        h('div', { class: 'field' }, h('label', { for: `ex${ei}-rest` }, 'Rest'), restSel),
        h('div', { class: 'field' }, h('label', { for: `ex${ei}-note` }, 'Note'), note),
      ),
      h('div', { class: `sets-${routine ? 'routine' : 'live'} kind-${ex.kind}`, role: 'group', 'aria-label': `${ex.name} sets` }, header, rows),
      h('div', { class: 'set-actions' },
        h('button', { type: 'button', class: 'btn small', id: `e${ei}-addset`, 'data-key': 'add-set', onClick: addSet }, '+ Add set'),
        ex.sets.length ? h('button', { type: 'button', class: 'btn small', 'data-key': 'remove-set', onClick: removeLastSet }, '− Remove last set') : null,
      ),
      h('p', { class: 'error', id: `e${ei}-addset-err`, role: 'alert' }),
    );
    const target = invalid
      ? card.querySelector(`#${routineFieldId(ei, invalid.si, invalid.field)}`)
      : focusKey && card.querySelector(`[data-key="${focusKey}"]`);
    if (target) {
      if (invalid) target.setAttribute('aria-invalid', 'true');
      target.focus({ preventScroll: !invalid });
      if (invalid) target.scrollIntoView({ block: 'center' });
    }
  }

  function setRow(ex, set, si, prevSets, invalid) {
    const prev = routine ? null : matchPrevious(prevSets, ex.sets, si);
    const n = si + 1;
    const warm = set.type === 'warmup';
    const input = (field, aria, extra = {}) => {
      const id = routineFieldId(ei, si, field);
      return h('input', {
        id, type: 'text', autocomplete: 'off', autocapitalize: 'none', enterkeyhint: 'done',
        inputmode: field === 'kg' ? 'decimal' : field === 'reps' ? 'numeric' : null,
        'aria-label': `${ex.name} set ${n} ${aria}`,
        placeholder: routine ? (field === 'seconds' ? '0:00' : field) : placeholderText(field, set, prev),
        value: field === 'seconds' && typeof set[field] === 'number' ? formatTime(set[field]) : inputText(set[field]),
        readonly: !!set.done,
        'aria-invalid': invalid && invalid.si === si && invalid.field === field ? 'true' : null,
        onInput: (ev) => {
          ev.target.removeAttribute('aria-invalid');
          ctx.update((d) => patchSet(d, ei, si, { [field]: ev.target.value === '' ? null : ev.target.value }));
        },
        ...extra,
      });
    };
    const typeBtn = h('button', {
      type: 'button', class: `set-btn${warm ? ' warm' : ''}`, 'data-key': `s${si}-type`,
      'aria-label': `Set ${n}, ${warm ? 'warm-up' : 'normal'} set. Tap to make it a ${warm ? 'normal set' : 'warm-up'}`,
      onClick: () => {
        ctx.update((d) => patchSet(d, ei, si, { type: warm ? 'normal' : 'warmup' }));
        draw(`s${si}-type`);
      },
    }, warm ? 'W' : String(n - ex.sets.slice(0, si).filter((s) => s.type === 'warmup').length));
    const inputs = ex.kind === 'time'
      ? [input('seconds', 'time (seconds or minutes:seconds)')]
      : [input('kg', ex.kind === 'bodyweight' ? 'added weight in kg' : 'weight in kg'), input('reps', 'reps')];
    const tick = routine ? null : h('button', {
      type: 'button', class: 'tick', 'data-key': `s${si}-tick`, 'aria-pressed': set.done ? 'true' : 'false',
      'aria-label': `${ex.name} set ${n}: mark as done`,
      onClick: () => toggle(si, prev),
    }, '✓');
    return h('div', { class: `set-row${set.done ? ' done' : ''}` },
      typeBtn,
      routine ? null : h('span', { class: 'set-prev' }, h('span', { class: 'visually-hidden' }, 'Previous: '), prev ? formatSet(prev, ex.kind) : '–'),
      inputs,
      tick,
    );
  }

  // Typing does not re-render, so these read the current values from the draft, never from the render's closure.
  function toggle(si, prev) {
    const ex = ctx.get().exercises[ei];
    const set = ex.sets[si];
    if (set.done) {
      ctx.update((d) => patchSet(d, ei, si, { done: false }));
      draw(`s${si}-tick`);
      return;
    }
    const r = completeSet(set, ex.kind, prev);
    if (r.missing) {
      draw(null, { si, field: r.missing });
      toast(`Enter the ${FIELD_NAMES[r.missing]} for set ${si + 1}.`);
      return;
    }
    ctx.update((d) => patchSet(d, ei, si, r.set));
    draw(`s${si}-tick`);
    if (ctx.onSetDone) ctx.onSetDone(ex);
  }

  function addSet() {
    // In a routine the copied values are real targets; while training they are only placeholders.
    const fresh = (sets) => {
      const set = nextSet(sets);
      const last = sets[sets.length - 1];
      return routine && last ? { ...set, kg: last.kg, reps: last.reps, seconds: last.seconds } : set;
    };
    ctx.update((d) => patchExercise(d, ei, { sets: [...d.exercises[ei].sets, fresh(d.exercises[ei].sets)] }));
    draw('add-set');
    const rows = card.querySelectorAll('.set-row');
    if (rows.length) rows[rows.length - 1].scrollIntoView({ block: 'nearest' });
  }

  async function removeLastSet() {
    const ex = ctx.get().exercises[ei];
    const set = ex.sets[ex.sets.length - 1];
    if (set.done && !(await confirmDialog({ title: 'Remove this set?', message: `Set ${ex.sets.length} of ${ex.name} is ticked as done.`, confirmLabel: 'Remove', danger: true }))) return;
    ctx.update((d) => patchExercise(d, ei, { sets: removeAt(d.exercises[ei].sets, d.exercises[ei].sets.length - 1) }));
    draw('add-set');
  }

  async function removeExercise() {
    const ex = ctx.get().exercises[ei];
    const needsAsk = routine || ex.sets.some((s) => s.done);
    if (needsAsk && !(await confirmDialog({ title: `Remove ${ex.name}?`, message: routine ? 'It is taken out of this routine.' : 'Its ticked sets will not be saved.', confirmLabel: 'Remove', danger: true }))) return;
    ctx.update((d) => ({ ...d, exercises: removeAt(d.exercises, ei) }));
    ctx.redrawAll('add-exercise');
  }

  function move(delta) {
    ctx.update((d) => ({ ...d, exercises: moveItem(d.exercises, ei, delta) }));
    ctx.redrawAll(`ex${ei + delta}-${delta < 0 ? 'up' : 'down'}`);
  }

  draw();
  return card;
}

/** All cards of a draft in one container; `redraw` rebuilds them (after an order or membership change). */
export function exerciseList(ctx) {
  const box = h('div', { class: 'ex-list' });
  const redraw = (focusKey = null) => {
    fill(box, ctx.get().exercises.map((_, i) => exerciseCard({ ...ctx, redrawAll: redraw }, i)));
    const el = focusKey && document.querySelector(`[data-key="${focusKey}"]`);
    if (el && !el.disabled) el.focus({ preventScroll: true });
    else if (focusKey) document.getElementById(focusKey)?.focus({ preventScroll: true });
  };
  redraw();
  return { el: box, redraw };
}
