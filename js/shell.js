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
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', ...(today.startsWith(String(y)) ? {} : { year: 'numeric' }),
  });
}

// ---------- navigation ----------

export const SCREENS = {};

// Each tab has a root screen. To add a tab (Progress, later): one entry here, one screen registered
// in SCREENS, one icon below.
export const TABS = [
  { id: 'diary', root: 'home', label: 'Diary' },
  { id: 'workouts', root: 'workouts', label: 'Workouts' },
  { id: 'progress', root: 'progress', label: 'Progress' },
];
const rootOf = (tab) => (TABS.find((t) => t.id === tab) || TABS[0]).root;
export const currentTab = () => (TABS.find((t) => t.root === app.stack[0].name) || TABS[0]).id;

// Things a screen starts (timers, wake lock, listeners) that must stop when it is replaced.
let leaveHooks = [];
export const onLeave = (fn) => void leaveHooks.push(fn);

const SVG_NS = 'http://www.w3.org/2000/svg';
function icon(paths) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
const TAB_ICONS = {
  diary: ['M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z', 'M5 17a3 3 0 0 1 3-3h11', 'M9 8h6'],
  progress: ['M4 4v16h16', 'M8 15l4-4 3 3 5-6'],
  workouts: ['M6.5 6.5v11', 'M17.5 6.5v11', 'M3.5 9v6', 'M20.5 9v6', 'M6.5 12h11'],
};

const tabbar = document.getElementById('tabbar');

function drawTabs() {
  if (!tabbar) return;
  const isRoot = app.stack.length === 1;
  tabbar.hidden = !isRoot;
  document.body.classList.toggle('has-tabs', isRoot);
  if (!isRoot) return;
  const active = currentTab();
  tabbar.replaceChildren(...TABS.map((t) =>
    h('button', {
      type: 'button', class: 'tab', 'aria-current': t.id === active ? 'page' : null,
      onClick: () => switchTab(t.id),
    }, icon(TAB_ICONS[t.id] || []), h('span', {}, t.label))));
}

export function render({ keepScroll = false } = {}) {
  for (const fn of leaveHooks.splice(0)) {
    try { fn(); } catch { /* a failing clean-up must not block the next screen */ }
  }
  document.body.classList.remove('has-rest');
  app.guard = null;
  app.pillEl = null;
  const top = app.stack[app.stack.length - 1];
  const el = SCREENS[top.name](top.params || {});
  root.replaceChildren(el);
  drawTabs();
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

/** Switching tab replaces the whole stack with that tab's root. */
export async function switchTab(tab) {
  if (!(await canLeave())) return;
  app.stack = [{ name: rootOf(tab), params: {} }];
  render();
}

/** The Home button: the root of the tab you are in. */
export async function goHome() {
  return switchTab(currentTab());
}

/** After a successful save: back to the list (root of `tab`, default the current one), without asking again. */
export function finishToHome(tab = currentTab()) {
  app.guard = null;
  app.stack = [{ name: rootOf(tab), params: {} }];
  render();
}

/** Open a screen on top of a tab's root, so Back lands on that tab (e.g. resuming a workout from the Diary). */
export function openIn(tab, name, params = {}) {
  app.guard = null;
  app.stack = [{ name: rootOf(tab), params: {} }, { name, params }];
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
