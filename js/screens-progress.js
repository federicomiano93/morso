// Progress tab: body weight, fruit and vegetables, protein, workouts per week and per-exercise records.
// The numbers come from progress.js, the drawing from charts.js. Each render reads the history once.

import { addDays, dateStr, isValidDate, nowIso, round1, tombstone, toNum } from './model.js';
import {
  dailyFood, exerciseHistory, records, trainedExercises, validateWeight, weightSeries, workoutsPerWeek,
} from './progress.js';
import { RECORD_LABELS, recordValue } from './progress-text.js';
import { barChart, lineChart, shortDate } from './charts.js';
import { searchExercises, formatTime } from './workout.js';
import { confirmDialog, fill, h, toast } from './ui.js';
import { SCREENS, app, dateLabel, field, finishToHome, fmt, go, header, render, showErrors, store } from './shell.js';

const NO_ROOM = 'This phone has no room left to save. Nothing was changed.';
const section = (title, id, ...body) => h('section', { class: 'card', 'aria-labelledby': id }, h('h2', { id }, title), ...body);
const when = (date) => { const l = dateLabel(date); return l === 'Today' || l === 'Yesterday' ? l.toLowerCase() : `on ${l}`; };
const avg = (list) => list.reduce((s, v) => s + v, 0) / list.length;

// ---------- the tab ----------

const RANGES = [
  { id: '1m', label: '1 month', days: 30 },
  { id: '3m', label: '3 months', days: 91 },
  { id: '1y', label: '1 year', days: 365 },
  { id: 'all', label: 'All', days: null },
];

SCREENS.progress = () => {
  const today = dateStr();
  // One read of each history per render.
  const workouts = store.listEntries('workout');
  const weights = weightSeries(store.listEntries('weight'));
  const food = dailyFood((d) => store.getDay(d), addDays(today, -13), today);
  const exercises = trainedExercises(workouts);

  return h('div', { class: 'screen' },
    h('header', { class: 'bar' },
      h('h1', {}, 'Progress'),
      h('div', { class: 'bar-actions' }, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Settings', onClick: () => go('settings') }, '⚙'))),
    weightSection(weights, today),
    produceSection(food),
    proteinSection(food),
    weeksSection(workouts, today),
    exercisesSection(exercises),
  );
};

// ---------- body weight ----------

function weightSection(series, today) {
  let range = '3m';
  let shown = 10;
  const chartBox = h('div', {});
  const listBox = h('div', {});
  const chips = h('div', { class: 'range-chips', role: 'group', 'aria-label': 'Time range' });

  const drawChart = () => {
    const r = RANGES.find((x) => x.id === range);
    const domain = r.days ? [addDays(today, -r.days), today] : null;
    fill(chips, RANGES.map((x) => h('button', {
      type: 'button', class: 'chip', 'aria-pressed': x.id === range ? 'true' : 'false',
      onClick: () => { range = x.id; drawChart(); },
    }, x.label)));
    const inRange = series.filter((p) => !domain || (p.date >= domain[0] && p.date <= domain[1]));
    fill(chartBox, lineChart({
      points: series.map((p) => ({ date: p.date, value: p.kg })),
      overlay: series.map((p) => ({ date: p.date, value: p.avg })),
      domain, unit: 'kg', label: 'Body weight',
      empty: inRange.length ? 'No weigh-ins in this range.' : 'No weigh-ins in this range. Try a longer one.',
    }));
  };

  const drawList = () => {
    const rows = series.slice().reverse();
    fill(listBox,
      h('h3', {}, 'Weigh-ins'),
      h('ul', { class: 'list' }, rows.slice(0, shown).map((p) =>
        h('li', {}, h('button', { type: 'button', class: 'row', 'aria-label': `Edit weigh-in of ${dateLabel(p.date)}: ${fmt(p.kg)} kg`, onClick: () => go('weight', { date: p.date }) },
          h('span', { class: 'row-name' }, `${fmt(p.kg)} kg`),
          h('span', { class: 'row-meta' }, dateLabel(p.date)))))),
      rows.length > shown ? h('button', { type: 'button', class: 'btn wide more', onClick: () => { shown += 10; drawList(); } }, 'Show more') : null);
  };

  const last = series[series.length - 1];
  drawChart();
  if (series.length) drawList();
  return section('Body weight', 'sec-weight',
    last
      ? h('p', { class: 'big-figure' }, `${fmt(last.kg)} kg `, h('small', {}, `${when(last.date)} · 7-day average ${fmt(last.avg)} kg`))
      : h('p', { class: 'empty' }, 'No weight yet. Add your first weigh-in to see the trend.'),
    h('button', { type: 'button', class: 'btn primary wide', onClick: () => go('weight', {}) }, 'Add weight'),
    series.length ? [chips, chartBox, listBox] : null);
}

// ---------- weight form ----------

SCREENS.weight = ({ date: editing }) => {
  const entries = store.listEntries('weight');
  const original = editing ? entries.find((e) => e.date === editing) : null;
  if (editing && !original) {
    queueMicrotask(() => { app.stack.pop(); render(); });
    return h('div', { class: 'screen' });
  }
  const latest = entries.slice().sort((a, b) => a.date.localeCompare(b.date)).pop();
  const dateInput = h('input', { id: 'wdate', type: 'date', value: original ? original.date : dateStr(), max: dateStr() });
  const kgInput = h('input', {
    id: 'wkg', type: 'text', inputmode: 'decimal', autocomplete: 'off',
    placeholder: latest ? `e.g. ${fmt(latest.kg)}` : 'kg', value: original ? String(original.kg) : '',
  });
  const snapshot = () => JSON.stringify([dateInput.value, kgInput.value.trim()]);
  const initial = snapshot();
  app.guard = () => snapshot() !== initial;

  async function save() {
    const date = dateInput.value;
    const errors = {};
    if (!isValidDate(date) || date > dateStr()) errors.wdate = 'Choose today or an earlier day.';
    const bad = validateWeight(kgInput.value);
    if (bad) errors.wkg = bad;
    if (!showErrors(errors, ['wdate', 'wkg'])) return;
    const kg = round1(toNum(kgInput.value));
    const clash = entries.find((e) => e.date === date && (!original || e.date !== original.date));
    if (clash && !(await confirmDialog({ title: 'Replace the weight of that day?', message: `${dateLabel(date)} already has ${fmt(clash.kg)} kg. It will be replaced with ${fmt(kg)} kg.`, confirmLabel: 'Replace' }))) return;
    if (original && !clash && !(await confirmDialog({ title: 'Save changes?', confirmLabel: 'Save' }))) return;
    const now = nowIso();
    const existing = clash || (original && original.date === date ? original : null);
    const rec = { id: `weight-${date}`, type: 'weight', date, kg, createdAt: existing ? existing.createdAt : now, updatedAt: now };
    if (!store.putEntries(date, [rec])) return toast(NO_ROOM);
    // Moved to another day: the old day keeps a tombstone so the move syncs.
    if (original && original.date !== date) store.putEntries(original.date, [tombstone(original)]);
    app.guard = null;
    toast('Weight saved.');
    finishToHome('progress');
  }

  async function remove() {
    if (!(await confirmDialog({ title: 'Delete this weigh-in?', message: `${fmt(original.kg)} kg on ${dateLabel(original.date)}.`, confirmLabel: 'Delete', danger: true }))) return;
    if (!store.putEntries(original.date, [tombstone(original)])) return toast(NO_ROOM);
    app.guard = null;
    toast('Weigh-in deleted.');
    finishToHome('progress');
  }

  return h('div', { class: 'screen' },
    header(original ? 'Edit weight' : 'Add weight'),
    field({ id: 'wdate', label: 'Date', control: dateInput }),
    field({ id: 'wkg', label: 'Weight (kg)', control: kgInput }),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn primary wide', onClick: save }, 'Save weight'),
      original ? h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': 'Delete this weigh-in', onClick: remove }, '🗑') : null),
  );
}

// ---------- food ----------

function produceSection(rows) {
  const logged = rows.filter((r) => r.fruit !== null);
  const chart = barChart({
    label: 'Fruit and vegetable portions per day, last 14 days', unit: 'portions', target: 5, targetLabel: 'Target',
    empty: 'Nothing logged in the last 14 days.',
    rows: rows.map((r) => ({
      label: dateLabel(r.date), axisLabel: String(+r.date.slice(8)),
      value: r.fruit === null ? null : r.fruit + r.vegetables,
      segments: r.fruit === null ? null : [{ key: 'vegetables', label: 'Vegetables', value: r.vegetables }, { key: 'fruit', label: 'Fruit', value: r.fruit }],
    })),
  });
  return section('Fruit and vegetables', 'sec-produce',
    logged.length
      ? [h('p', {}, `Average on the ${logged.length} day${logged.length === 1 ? '' : 's'} with food logged: ${fmt(avg(logged.map((r) => r.fruit)))} portions of fruit and ${fmt(avg(logged.map((r) => r.vegetables)))} of vegetables.`),
        chart,
        logged.length < rows.length ? h('p', { class: 'hint' }, 'Empty slots are days with no food logged. They are unknown, not zero.') : null]
      : h('p', { class: 'empty' }, 'Nothing logged in the last 14 days. Meals you add in the Diary appear here.'));
}

function proteinSection(rows) {
  const logged = rows.filter((r) => r.protein !== null);
  return section('Protein', 'sec-protein',
    logged.length
      ? [h('p', {}, `Average on the ${logged.length} day${logged.length === 1 ? '' : 's'} with food logged: ${fmt(avg(logged.map((r) => r.protein)))} g.`),
        barChart({
          label: 'Protein per day, last 14 days', unit: 'g', empty: 'Nothing logged in the last 14 days.',
          rows: rows.map((r) => ({ label: dateLabel(r.date), axisLabel: String(+r.date.slice(8)), value: r.protein })),
        }),
        logged.length < rows.length ? h('p', { class: 'hint' }, 'Empty slots are days with no food logged. They are unknown, not zero.') : null]
      : h('p', { class: 'empty' }, 'Nothing logged in the last 14 days. Meals you add in the Diary appear here.'));
}

// ---------- workouts per week ----------

function weeksSection(workouts, today) {
  const weeks = workoutsPerWeek(workouts, today, 12);
  const total = weeks.reduce((s, w) => s + w.count, 0);
  return section('Workouts per week', 'sec-weeks',
    total
      ? [h('p', {}, `${total} workout${total === 1 ? '' : 's'} in the last 12 weeks.`),
        barChart({
          label: 'Workouts per week, last 12 weeks', unit: '', integer: true,
          rows: weeks.map((w) => ({ label: `Week of ${shortDate(w.start)}`, axisLabel: shortDate(w.start), value: w.count })),
        })]
      : h('p', { class: 'empty' }, 'No workouts in the last 12 weeks. Finish one in the Workouts tab and it shows up here.'));
}

// ---------- exercises ----------

function exercisesSection(list) {
  const box = h('div', {});
  let query = '';
  const draw = () => {
    const ids = new Set(searchExercises(list.map((x) => ({ id: x.exerciseId, name: x.name })), query).map((x) => x.id));
    const shown = query.trim() ? list.filter((x) => ids.has(x.exerciseId)) : list;
    fill(box,
      shown.length
        ? h('ul', { class: 'list' }, shown.map((x) =>
          h('li', {}, h('button', { type: 'button', class: 'row', onClick: () => go('exerciseProgress', { exerciseId: x.exerciseId }) },
            h('span', { class: 'row-name' }, x.name),
            h('span', { class: 'row-meta' }, `${x.sessions} session${x.sessions === 1 ? '' : 's'} · last: ${dateLabel(x.lastDate)}`)))))
        : h('p', { class: 'empty' }, 'No exercise matches.'));
  };
  draw();
  return section('Exercises', 'sec-exercises',
    list.length
      ? [h('p', { class: 'sub' }, 'Records and charts for each exercise you have trained.'),
        list.length > 10
          ? h('div', { class: 'field' },
            h('label', { for: 'xq', class: 'visually-hidden' }, 'Search your exercises'),
            h('input', { id: 'xq', type: 'search', placeholder: 'Search your exercises', autocomplete: 'off', onInput: (ev) => { query = ev.target.value; draw(); } }))
          : null,
        box]
      : h('p', { class: 'empty' }, 'No exercises yet. Records appear here once you have finished a workout.'));
}

// What a session achieved, as one line.
function sessionText(p) {
  if (p.kind === 'time') return formatTime(p.seconds);
  if (p.kind === 'bodyweight') return `${p.reps ?? '–'} reps${p.kg ? ` · +${p.kg} kg` : ''}`;
  return `${p.kg ?? '–'} kg${p.e1rm ? ` · est. 1RM ${p.e1rm} kg` : ''}`;
}

SCREENS.exerciseProgress = ({ exerciseId }) => {
  const workouts = store.listEntries('workout');
  const history = exerciseHistory(workouts, exerciseId);
  if (!history.length) {
    queueMicrotask(() => { app.stack.pop(); render(); });
    return h('div', { class: 'screen' });
  }
  const kind = history[0].kind;
  // The name it was logged with, from its latest session.
  const name = (trainedExercises(workouts).find((x) => x.exerciseId === exerciseId) || { name: 'Exercise' }).name;
  const recs = records(history);
  // Estimated maxes only exist for sets of up to 12 reps; fall back to the heaviest weight when no session has one.
  const useE1rm = kind === 'weight' && history.some((p) => p.e1rm !== null);
  const field_ = kind === 'time' ? 'seconds' : kind === 'bodyweight' ? 'reps' : useE1rm ? 'e1rm' : 'kg';
  const unit = kind === 'time' ? '' : kind === 'bodyweight' ? 'reps' : 'kg';
  const points = history.filter((p) => p[field_] !== null).map((p) => ({ date: p.date, value: p[field_] }));
  const chartLabel = kind === 'time' ? `${name}, longest time per session` : kind === 'bodyweight' ? `${name}, most reps per session`
    : useE1rm ? `${name}, estimated one-rep max per session` : `${name}, heaviest weight per session`;
  let shown = 10;
  const sessions = h('div', {});
  const drawSessions = () => {
    const rows = history.slice().reverse();
    fill(sessions,
      h('ul', { class: 'list' }, rows.slice(0, shown).map((p) => h('li', { class: 'plain' }, h('strong', {}, dateLabel(p.date)), ` · ${sessionText(p)}`))),
      rows.length > shown ? h('button', { type: 'button', class: 'btn wide more', onClick: () => { shown += 10; drawSessions(); } }, 'Show more') : null);
  };
  drawSessions();

  return h('div', { class: 'screen' },
    header(name, { home: true }),
    section('Records', 'sec-records',
      h('ul', { class: 'record-list' }, Object.entries(recs).map(([type, r]) =>
        h('li', {},
          h('span', {}, RECORD_LABELS[type] + (kind === 'bodyweight' && type === 'kg' ? ' (added)' : '')),
          h('span', {}, h('strong', {}, recordValue(type, r.value, kind).replace('est. ', '')), h('span', { class: 'rec-date' }, ` · ${dateLabel(r.date)}`)))))),
    section('Over time', 'sec-time',
      lineChart({ points, unit, label: chartLabel, format: kind === 'time' ? formatTime : null, empty: 'Nothing to chart yet.' })),
    section('Sessions', 'sec-sessions', sessions),
  );
};

