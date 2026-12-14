// Tiny SVG charts (no library, no inline styles: colours come from classes in app.css).
// The geometry is pure and exported so it can be unit-tested; the draw functions only turn it into SVG.
// Every chart is an image with a one-sentence label, followed by "Show as table" with the same numbers.

import { niceTicks } from './progress.js';
import { h } from './ui.js';

export const CHART_W = 320;
const MARGIN = { l: 40, r: 10, t: 10, b: 24 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- pure geometry ----------

export const dayNumber = (date) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 86400000;
export const shortDate = (date) => `${+date.slice(8, 10)} ${MONTHS[+date.slice(5, 7) - 1]}`;
const r1 = (n) => Math.round(n * 10) / 10;
const plain = (v) => String(Math.round(v * 100) / 100);

function plotArea(height) {
  return { l: MARGIN.l, r: CHART_W - MARGIN.r, t: MARGIN.t, b: height - MARGIN.b };
}

/** Indexes to label so labels never overlap; always includes the last one. */
export function labelIndexes(n, maxLabels) {
  if (n <= 0) return [];
  const step = Math.max(1, Math.ceil(n / Math.max(1, maxLabels)));
  const out = [];
  for (let i = n - 1; i >= 0; i -= step) out.unshift(i);
  return out;
}

/**
 * Where everything goes in a line chart. x follows the real date, so a gap in time is a gap in the
 * line. `domain` ([from, to]) fixes the time span; otherwise it covers the data.
 */
export function lineLayout({ points = [], overlay = [], domain = null, height = 190 }) {
  const area = plotArea(height);
  const inRange = (p) => !domain || (p.date >= domain[0] && p.date <= domain[1]);
  const pts = points.filter(inRange);
  const ov = overlay.filter(inRange);
  const all = [...pts, ...ov];
  if (!all.length) return { empty: true, area, height, ticks: [], dots: [], line: '', xLabels: [] };

  const days = all.map((p) => dayNumber(p.date));
  const from = domain ? dayNumber(domain[0]) : Math.min(...days);
  const to = domain ? dayNumber(domain[1]) : Math.max(...days);
  const xOf = (date) => (to === from ? (area.l + area.r) / 2 : area.l + ((dayNumber(date) - from) / (to - from)) * (area.r - area.l));
  const values = all.map((p) => p.value);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const yOf = (v) => (hi === lo ? (area.t + area.b) / 2 : area.b - ((v - lo) / (hi - lo)) * (area.b - area.t));

  // With an overlay (the average) the points are only dots; otherwise the points are joined.
  const lineSource = (ov.length ? ov : pts).slice().sort((a, b) => a.date.localeCompare(b.date));
  const line = lineSource.map((p, i) => `${i ? 'L' : 'M'}${r1(xOf(p.date))} ${r1(yOf(p.value))}`).join(' ');
  const dots = pts.map((p) => ({ x: r1(xOf(p.date)), y: r1(yOf(p.value)), date: p.date, value: p.value }));

  const first = domain ? domain[0] : new Date(from * 86400000).toISOString().slice(0, 10);
  const last = domain ? domain[1] : new Date(to * 86400000).toISOString().slice(0, 10);
  // Across years the day says little and the year is needed: "Dec 2025".
  const text = first.slice(0, 4) === last.slice(0, 4) ? shortDate : (d) => `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
  const xLabels = first === last
    ? [{ x: r1((area.l + area.r) / 2), text: shortDate(first), anchor: 'middle' }]
    : [{ x: area.l, text: text(first), anchor: 'start' }, { x: area.r, text: text(last), anchor: 'end' }];
  return { empty: false, area, height, ticks: ticks.map((v) => ({ v, y: r1(yOf(v)) })), dots, line, xLabels, single: lineSource.length === 1 };
}

/** Bars from 0; a null value is an empty slot, never a zero bar. Segments stack from the bottom. */
export function barLayout({ rows = [], target = null, height = 170, integer = false }) {
  const area = plotArea(height);
  const total = (row) => (row.segments ? row.segments.reduce((s, x) => s + (x.value || 0), 0) : row.value);
  const peak = Math.max(0, target || 0, ...rows.map((r) => (r.value === null ? 0 : total(r))));
  // Counts (workouts) only have whole-number ticks.
  const ticks = integer
    ? (peak <= 5 ? Array.from({ length: Math.max(1, Math.ceil(peak)) + 1 }, (_, i) => i) : niceTicks(0, peak, 4).filter(Number.isInteger))
    : niceTicks(0, peak || 1, 4);
  const hi = ticks[ticks.length - 1];
  const yOf = (v) => area.b - (v / hi) * (area.b - area.t);
  const n = rows.length || 1;
  const slot = (area.r - area.l) / n;
  const w = Math.max(2, Math.min(28, slot * 0.7));
  const bars = rows.map((row, i) => {
    const x = r1(area.l + slot * i + (slot - w) / 2);
    if (row.value === null || row.value === undefined) return { x, w: r1(w), empty: true, segments: [], label: row.axisLabel ?? row.label };
    let acc = 0;
    const segments = (row.segments || [{ key: 'value', value: row.value }]).map((s, k) => {
      const v = Math.max(0, s.value || 0);
      const y1 = yOf(acc + v);
      const y0 = yOf(acc);
      acc += v;
      return { key: s.key, index: k, value: v, y: r1(y1), h: r1(Math.max(0, y0 - y1)) };
    });
    return { x, w: r1(w), empty: false, segments, label: row.axisLabel ?? row.label };
  });
  const labelAt = labelIndexes(rows.length, 7);
  return {
    area, height, ticks: ticks.map((v) => ({ v, y: r1(yOf(v)) })), bars,
    targetY: target ? r1(yOf(target)) : null,
    xLabels: labelAt.map((i) => ({ x: r1(bars[i].x + bars[i].w / 2), text: bars[i].label })),
  };
}

// ---------- drawing ----------

const SVG = 'http://www.w3.org/2000/svg';
function el(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) node.setAttribute(k, String(v));
  for (const c of children) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return node;
}

function axes(layout, format) {
  const { area, ticks } = layout;
  return [
    ...ticks.map((t) => el('line', { class: 'chart-grid', x1: area.l, x2: area.r, y1: t.y, y2: t.y })),
    ...ticks.map((t) => el('text', { class: 'chart-text', x: area.l - 5, y: t.y + 4, 'text-anchor': 'end' }, format(t.v))),
  ];
}

function tableOf(caption, head, rows) {
  return h('details', { class: 'chart-table' },
    h('summary', {}, 'Show as table'),
    h('table', {},
      h('caption', { class: 'visually-hidden' }, caption),
      h('thead', {}, h('tr', {}, head.map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => (i === 0 ? h('th', { scope: 'row' }, c) : h('td', {}, c))))))));
}

function legendOf(items) {
  return h('ul', { class: 'chart-legend' }, items.map(([cls, text]) => h('li', {}, h('span', { class: `swatch ${cls}`, 'aria-hidden': 'true' }), text)));
}

function figure(svg, legend, table) {
  return h('figure', { class: 'chart' }, svg, legend, table);
}

function emptyChart(label, message) {
  return h('figure', { class: 'chart' }, h('p', { class: 'empty', role: 'img', 'aria-label': `${label}: ${message}` }, message));
}

/** points / overlay: [{date, value}] oldest first. */
export function lineChart({ points = [], overlay = [], unit = '', label, format = null, domain = null, overlayLabel = '7-day average', pointLabel = 'Each weigh-in', empty = 'No data yet.' }) {
  const fmt = format || ((v) => plain(v));
  const withUnit = (v) => (format ? format(v) : `${plain(v)}${unit ? ` ${unit}` : ''}`);
  const layout = lineLayout({ points, overlay, domain });
  if (layout.empty) return emptyChart(label, empty);

  const shown = [...(overlay.length ? overlay : points)].sort((a, b) => a.date.localeCompare(b.date));
  const ys = points.filter((p) => !domain || (p.date >= domain[0] && p.date <= domain[1])).map((p) => p.value);
  const latest = shown[shown.length - 1];
  const summary = `${label}: latest ${withUnit(latest.value)} on ${shortDate(latest.date)}, `
    + (ys.length > 1 ? `ranging from ${withUnit(Math.min(...ys))} to ${withUnit(Math.max(...ys))}.` : 'one measurement so far.');

  const dotR = layout.dots.length > 120 ? 1.6 : 3;
  const svg = el('svg', { class: 'chart-svg', viewBox: `0 0 ${CHART_W} ${layout.height}`, role: 'img', 'aria-label': summary, focusable: 'false' },
    ...axes(layout, fmt),
    layout.single ? null : el('path', { class: 'chart-line', d: layout.line, fill: 'none' }),
    ...layout.dots.map((d) => el('circle', { class: 'chart-dot', cx: d.x, cy: d.y, r: dotR })),
    ...layout.xLabels.map((l) => el('text', { class: 'chart-text', x: l.x, y: layout.height - 6, 'text-anchor': l.anchor }, l.text)));

  const ovByDate = new Map(overlay.map((p) => [p.date, p.value]));
  const rows = [...points].sort((a, b) => b.date.localeCompare(a.date)).map((p) => [`${shortDate(p.date)} ${p.date.slice(0, 4)}`, withUnit(p.value), ...(overlay.length ? [ovByDate.has(p.date) ? withUnit(ovByDate.get(p.date)) : '–'] : [])]);
  const table = tableOf(label, ['Date', unit ? `Value (${unit})` : 'Value', ...(overlay.length ? [overlayLabel] : [])], rows);
  const legend = overlay.length ? legendOf([['chart-dot-key', pointLabel], ['chart-line-key', overlayLabel]]) : null;
  return figure(svg, legend, table);
}

/** rows: [{label, axisLabel?, value|null, segments?: [{key, label, value}]}] */
export function barChart({ rows = [], target = null, targetLabel = 'Target', unit = '', label, empty = 'No data yet.', integer = false }) {
  const known = rows.filter((r) => r.value !== null && r.value !== undefined);
  if (!rows.length || !known.length) return emptyChart(label, empty);
  const layout = barLayout({ rows, target, integer });
  const { area } = layout;
  const fmtNum = (v) => `${plain(v)}${unit ? ` ${unit}` : ''}`;
  const avg = known.reduce((s, r) => s + r.value, 0) / known.length;
  const summary = `${label}: ${known.length} of ${rows.length} periods have data, average ${fmtNum(avg)}, highest ${fmtNum(Math.max(...known.map((r) => r.value)))}`
    + `${target ? `, target ${plain(target)}` : ''}.`;

  const svg = el('svg', { class: 'chart-svg', viewBox: `0 0 ${CHART_W} ${layout.height}`, role: 'img', 'aria-label': summary, focusable: 'false' },
    ...axes(layout, plain),
    ...layout.bars.map((b) => (b.empty
      ? el('rect', { class: 'chart-empty', x: b.x, y: area.b - 14, width: b.w, height: 14, rx: 2 })
      : el('g', {}, ...b.segments.filter((s) => s.h > 0).map((s) => el('rect', { class: `chart-seg chart-seg-${s.index}`, x: b.x, y: s.y, width: b.w, height: s.h }))))),
    layout.targetY === null ? null : el('line', { class: 'chart-target', x1: area.l, x2: area.r, y1: layout.targetY, y2: layout.targetY }),
    layout.targetY === null ? null : el('text', { class: 'chart-text chart-halo', x: area.r, y: layout.targetY - 4, 'text-anchor': 'end' }, `${targetLabel} ${plain(target)}`),
    ...layout.xLabels.map((l) => el('text', { class: 'chart-text', x: l.x, y: layout.height - 6, 'text-anchor': 'middle' }, l.text)));

  const keys = [];
  for (const r of rows) for (const s of r.segments || []) if (!keys.find((k) => k.key === s.key)) keys.push(s);
  const legendItems = [
    ...(keys.length > 1 ? keys.map((s, i) => [`chart-seg-${i}`, s.label]) : []),
    ...(target ? [['chart-target-key', `${targetLabel} ${plain(target)}`]] : []),
    ...(rows.some((r) => r.value === null || r.value === undefined) ? [['chart-empty-key', 'No data']] : []),
  ];
  const segCols = keys.length > 1 ? keys.map((s) => s.label) : [];
  const tableRows = rows.map((r) => [
    r.label,
    ...(r.value === null || r.value === undefined ? ['No data', ...segCols.map(() => '–')] : [fmtNum(r.value), ...segCols.map((_, i) => fmtNum(((r.segments || [])[i] || {}).value || 0))]),
  ]);
  return figure(svg, legendItems.length ? legendOf(legendItems) : null,
    tableOf(label, ['Period', unit ? `Total (${unit})` : 'Total', ...segCols], tableRows));
}
