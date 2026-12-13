// Fasting: the card on the Diary, the editor of the running fast and the list of finished ones.
// The running fast is a draft saved on the phone; it becomes a diary entry only when it ends.
// Wording stays neutral on purpose: no streaks, no praise, no failure when a fast ends early.

import { newId, nowIso, tombstone, toNum } from './model.js';
import { FAST_TARGETS, clockLabel, fastProgress, fastTargetText, finishFast, formatElapsed, fromLocalInput, toLocalInput, validateFast } from './daily.js';
import { confirmDialog, fill, h, toast } from './ui.js';
import { SCREENS, app, dateLabel, field, finishToHome, go, header, onLeave, render, selectEl, showErrors, store } from './shell.js';

const NO_ROOM = 'This phone has no room left to save. Nothing was changed.';
const TARGET_OPTIONS = FAST_TARGETS.map((h_) => [String(h_), `${h_} h`]);
const targetValue = (v) => (toNum(v) ? String(toNum(v)) : '');
const targetText = (fast) => (toNum(fast.targetH) ? `target ${toNum(fast.targetH)} h` : 'no target');

// ---------- the card on the Diary ----------

export function fastingCard() {
  const card = h('section', { class: 'card fasting', 'aria-labelledby': 'fast-h' });
  let timer = null;
  let elapsedEl = null;
  let targetEl = null;
  let barEl = null;

  const stopTimer = () => { clearInterval(timer); timer = null; };
  function tick() {
    const fast = store.getDraft('fast');
    if (!fast || !elapsedEl) return;
    const p = fastProgress(fast);
    elapsedEl.textContent = `Fasting for ${formatElapsed(p.ms)}`;
    if (targetEl) targetEl.textContent = `Target: ${fastTargetText(fast)}`;
    if (barEl) barEl.value = p.percent ?? 0;
  }
  const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
  document.addEventListener('visibilitychange', onVisible);
  onLeave(() => { stopTimer(); document.removeEventListener('visibilitychange', onVisible); });

  function start(targetH) {
    const now = nowIso();
    if (!store.saveDraft('fast', { id: newId(), startedAt: now, targetH: targetH || null, createdAt: now })) return toast('This phone has no room left to start a fast.');
    store.saveSettings({ fastTarget: targetH || null });
    draw();
    document.getElementById('fast-end')?.focus();
  }

  async function end() {
    const fast = store.getDraft('fast');
    if (!fast) return draw();
    const now = nowIso();
    const problem = validateFast(fast.startedAt, now);
    if (problem) return toast(`${problem} Use Edit to correct it.`, { ms: 7000 });
    const elapsed = formatElapsed(fastProgress(fast).ms);
    if (!(await confirmDialog({ title: 'End this fast?', message: `You have been fasting for ${elapsed}.`, confirmLabel: 'End fast' }))) return;
    const entry = finishFast(fast, nowIso());
    if (!store.putEntries(entry.date, [entry])) return toast('This phone has no room left to save. The fast is still running: free some space and end it again.', { ms: 8000 });
    store.clearDraft('fast');
    toast(`Fast ended after ${elapsed}.`);
    draw();
  }

  function draw() {
    stopTimer();
    elapsedEl = targetEl = barEl = null;
    const fast = store.getDraft('fast');
    if (!fast) {
      const last = toNum(store.getSettings().fastTarget);
      const sel = selectEl('fast-target', TARGET_OPTIONS, last ? String(last) : '', 'No target');
      return fill(card,
        h('h2', { id: 'fast-h' }, 'Fasting'),
        h('div', { class: 'field' }, h('label', { for: 'fast-target' }, 'Target (optional)'), sel),
        h('button', { type: 'button', class: 'btn primary wide', onClick: () => start(toNum(sel.value)) }, 'Start a fast'),
        h('button', { type: 'button', class: 'link', onClick: () => go('fasting') }, 'Past fasts'));
    }
    const p = fastProgress(fast);
    elapsedEl = h('p', { class: 'big-figure' });
    targetEl = p.endsAt ? h('p', { class: 'sub' }) : null;
    barEl = p.endsAt ? h('progress', { max: '100', value: String(p.percent ?? 0), 'aria-label': `Progress towards the ${toNum(fast.targetH)} h target` }) : null;
    fill(card,
      h('h2', { id: 'fast-h' }, 'Fasting'),
      elapsedEl, targetEl, barEl,
      h('p', { class: 'hint' }, 'No alert is sent when the target is reached: the app cannot send one.'),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn primary', id: 'fast-end', onClick: end }, 'End fast'),
        h('button', { type: 'button', class: 'link', onClick: () => go('fastEdit', { running: true }) }, 'Edit')));
    tick();
    timer = setInterval(tick, 30000);
  }

  draw();
  return card;
}

// ---------- list of finished fasts ----------

SCREENS.fasting = () => {
  const running = store.getDraft('fast');
  const all = store.listEntries('fast').sort((a, b) => (b.endedAt || '').localeCompare(a.endedAt || ''));
  let shown = 10;
  const box = h('div', {});
  const draw = () => fill(box,
    all.length
      ? [h('ul', { class: 'list' }, all.slice(0, shown).map((f) =>
        h('li', {}, h('button', { type: 'button', class: 'row', onClick: () => go('fastEdit', { id: f.id, date: f.date }) },
          h('span', { class: 'row-name' }, `${formatElapsed(Date.parse(f.endedAt) - Date.parse(f.startedAt))}`),
          h('span', { class: 'row-meta' }, `${dateLabel(f.date)} · ${clockLabel(f.startedAt, new Date(f.endedAt))} to ${clockLabel(f.endedAt, new Date(f.endedAt))} · ${targetText(f)}`))))),
        all.length > shown ? h('button', { type: 'button', class: 'btn wide more', onClick: () => { shown += 10; draw(); } }, 'Show more') : null]
      : h('p', { class: 'empty' }, 'No finished fasts yet. A fast you end on the Diary appears here.'));
  draw();
  return h('div', { class: 'screen' },
    header('Fasts', { home: true }),
    running
      ? h('section', { class: 'card' }, h('h2', {}, 'Running now'),
        h('p', {}, `Started ${clockLabel(running.startedAt)}, ${targetText(running)}.`),
        h('button', { type: 'button', class: 'btn', onClick: () => go('fastEdit', { running: true }) }, 'Edit the running fast'))
      : null,
    h('h2', {}, 'Finished fasts'),
    box);
};

// ---------- editing a fast (running or finished) ----------

SCREENS.fastEdit = ({ running = false, id, date }) => {
  const draft = running ? store.getDraft('fast') : null;
  const original = running ? null : store.listEntries('fast').find((f) => f.id === id && f.date === date);
  const base = draft || original;
  if (!base) {
    queueMicrotask(() => { app.stack.pop(); render(); });
    return h('div', { class: 'screen' });
  }
  const max = toLocalInput(new Date().toISOString());
  const startInput = h('input', { id: 'fstart', type: 'datetime-local', value: toLocalInput(base.startedAt), max });
  const endInput = running ? null : h('input', { id: 'fend', type: 'datetime-local', value: toLocalInput(base.endedAt), max });
  const targetSel = selectEl('ftarget', TARGET_OPTIONS, targetValue(base.targetH), 'No target');
  const snapshot = () => JSON.stringify([startInput.value, endInput && endInput.value, targetSel.value]);
  const initial = snapshot();
  app.guard = () => snapshot() !== initial;

  async function save() {
    const errors = {};
    // A time left as it was keeps its exact value: in the hour repeated in autumn the text alone is ambiguous.
    const exact = (input, iso) => (input.value === toLocalInput(iso) ? iso : fromLocalInput(input.value));
    const startedAt = exact(startInput, base.startedAt);
    const endedAt = running ? nowIso() : exact(endInput, base.endedAt);
    if (!startedAt) errors.fstart = 'Enter a start time that exists (not one skipped when the clocks changed).';
    if (!endedAt) errors.fend = 'Enter an end time that exists (not one skipped when the clocks changed).';
    if (startedAt && endedAt) {
      const problem = validateFast(startedAt, endedAt);
      if (problem) errors[/end/.test(problem) && !running ? 'fend' : 'fstart'] = problem;
    }
    if (!showErrors(errors, running ? ['fstart'] : ['fstart', 'fend'])) return;
    if (!(await confirmDialog({ title: 'Save changes?', message: running ? 'The running fast changes to this start and target.' : 'The fast is replaced with this version.', confirmLabel: 'Save' }))) return;
    const targetH = toNum(targetSel.value) || null;
    if (running) {
      if (!store.saveDraft('fast', { ...draft, startedAt, targetH })) return toast(NO_ROOM);
    } else {
      const entry = finishFast({ ...original, startedAt, targetH }, endedAt);
      if (!store.moveEntry(original, entry)) return toast(NO_ROOM);
    }
    app.guard = null;
    toast('Fast saved.');
    finishToHome('diary');
  }

  async function remove() {
    const message = running ? 'The running fast is thrown away: nothing is saved.' : 'It is removed from your history.';
    if (!(await confirmDialog({ title: running ? 'Discard this fast?' : 'Delete this fast?', message, confirmLabel: running ? 'Discard' : 'Delete', danger: true }))) return;
    if (running) store.clearDraft('fast');
    else if (!store.putEntries(original.date, [tombstone(original)])) return toast(NO_ROOM);
    app.guard = null;
    toast(running ? 'Fast discarded.' : 'Fast deleted.');
    finishToHome('diary');
  }

  return h('div', { class: 'screen' },
    header(running ? 'Edit running fast' : 'Edit fast'),
    field({ id: 'fstart', label: 'Started', control: startInput }),
    endInput ? field({ id: 'fend', label: 'Ended', control: endInput }) : null,
    field({ id: 'ftarget', label: 'Target (optional)', control: targetSel }),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn primary wide', onClick: save }, 'Save'),
      h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': running ? 'Discard this fast' : 'Delete this fast', onClick: remove }, '🗑')),
  );
};
