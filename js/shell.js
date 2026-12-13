// Morso shell: store set-up, navigation stack and the building blocks every screen shares.
// Screen modules import from here and register themselves in SCREENS; this file never imports a screen,
// so there are no circular imports.

import { GROUPS, addDays, dateStr } from './model.js';
import { createStore, memoryStorage } from './store.js';
import { STARTER_FOODS } from './starter-foods.js';
import { confirmDialog, h } from './ui.js';

function pickStorage() {
  try {
    const s = window.localStorage;
    s.setItem('morso:probe', '1');
    s.removeItem('morso:probe');
    return s;
  } catch {
    return null;
  }
}
export const storage = pickStorage();
export const store = createStore(storage || memoryStorage());
store.seedFoods(STARTER_FOODS);

const root = document.getElementById('screen');
export const app = {
  date: dateStr(),
  followToday: true,
  stack: [{ name: 'home', params: {} }],
  guard: null, // returns true when the open screen has unsaved edits
  sync: { state: 'idle', message: '' },
  pillEl: null,
};

export const GROUP_OPTIONS = GROUPS.map((g) => [g.id, g.label]);
export const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-GB');

export function dateLabel(date) {
  const today = dateStr();
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  if (date === addDays(today, 1)) return 'Tomorrow';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

// ---------- navigation ----------

export const SCREENS = {};

export function render({ keepScroll = false } = {}) {
  app.guard = null;
  app.pillEl = null;
  const top = app.stack[app.stack.length - 1];
  const el = SCREENS[top.name](top.params || {});
  root.replaceChildren(el);
  if (keepScroll) return;
  window.scrollTo(0, 0);
  const heading = el.querySelector('h1');
  if (heading) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
}

export const go = (name, params = {}) => {
  app.stack.push({ name, params });
  render();
};
export const replaceTop = (name, params = {}) => {
  app.stack[app.stack.length - 1] = { name, params };
  render();
};

export async function canLeave() {
  if (!app.guard || !app.guard()) return true;
  return confirmDialog({
    title: 'Discard your changes?',
    message: 'You have edits that are not saved yet.',
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    danger: true,
  });
}

export async function back() {
  if (app.stack.length <= 1 || !(await canLeave())) return;
  app.stack.pop();
  render();
}

export async function goHome() {
  if (!(await canLeave())) return;
  app.stack = [{ name: 'home', params: {} }];
  render();
}

/** After a successful save: back to the list (home), without asking again. */
export function finishToHome() {
  app.guard = null;
  app.stack = [{ name: 'home', params: {} }];
  render();
}

// ---------- shared pieces ----------

export function header(title, { back: showBack = true, home = false, actions = [] } = {}) {
  return h('header', { class: 'bar' },
    showBack ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Back', onClick: back }, '‹') : null,
    h('h1', {}, title),
    h('div', { class: 'bar-actions' },
      ...actions,
      home ? h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Home', onClick: goHome }, '⌂') : null,
    ),
  );
}

export function field({ id, label, control, error, hint }) {
  const describedBy = [error ? `${id}-err` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ');
  if (describedBy) control.setAttribute('aria-describedby', describedBy);
  if (error) control.setAttribute('aria-invalid', 'true');
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    control,
    hint ? h('p', { class: 'hint', id: `${id}-hint` }, hint) : null,
    h('p', { class: 'error', id: `${id}-err`, role: 'alert' }, error || ''),
  );
}

export function selectEl(id, options, value, placeholder) {
  return h('select', { id },
    placeholder ? h('option', { value: '' }, placeholder) : null,
    options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)),
  );
}

export const numInput = (id, value, placeholder = '') =>
  h('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder, value: value === null || value === undefined ? '' : String(value) });

export function setError(id, message) {
  const err = document.getElementById(`${id}-err`);
  const ctl = document.getElementById(id);
  if (err) err.textContent = message || '';
  if (ctl) {
    if (message) ctl.setAttribute('aria-invalid', 'true');
    else ctl.removeAttribute('aria-invalid');
  }
}

/** Show errors, jump to and focus the first empty/invalid field (P20). Returns true when valid. */
export function showErrors(errors, order) {
  for (const id of order) setError(id, errors[id]);
  const first = order.find((id) => errors[id]);
  if (first) {
    const ctl = document.getElementById(first);
    ctl.scrollIntoView({ block: 'center' });
    ctl.focus();
    return false;
  }
  return true;
}
