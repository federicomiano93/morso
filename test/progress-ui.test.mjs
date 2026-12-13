import test from 'node:test';
import assert from 'node:assert/strict';
import { barLayout, labelIndexes, lineLayout, shortDate } from '../js/charts.js';
import { newRecordSummary, recordValue } from '../js/progress-text.js';

const day = (n) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);

test('line layout places points by real date, so a gap in time is a gap on the axis', () => {
  const l = lineLayout({ points: [{ date: day(0), value: 80 }, { date: day(1), value: 80 }, { date: day(30), value: 78 }] });
  const [a, b, c] = l.dots;
  assert.ok(b.x - a.x < (c.x - b.x) / 10, 'one day apart is much closer than 29 days apart');
  assert.equal(a.x, l.area.l);
  assert.equal(c.x, l.area.r);
  assert.ok(c.y > a.y, 'lower weight is drawn lower');
  assert.deepEqual(l.xLabels.map((x) => x.text), ['1 Jan', '31 Jan']);
});

test('line layout copes with no points, one point and equal values', () => {
  assert.equal(lineLayout({ points: [] }).empty, true);
  const one = lineLayout({ points: [{ date: day(3), value: 70 }] });
  assert.equal(one.dots.length, 1);
  assert.equal(one.xLabels.length, 1);
  assert.ok(Number.isFinite(one.dots[0].x) && Number.isFinite(one.dots[0].y));
  const same = lineLayout({ points: [day(0), day(5)].map((date) => ({ date, value: 60 })) });
  for (const d of same.dots) assert.ok(Number.isFinite(d.y));
  assert.ok(same.ticks.length >= 2);
});

test('line layout stays finite and inside the plot with 400 points', () => {
  const points = Array.from({ length: 400 }, (_, i) => ({ date: day(i), value: 80 - (i % 7) * 0.3 }));
  const l = lineLayout({ points });
  assert.equal(l.dots.length, 400);
  for (const d of l.dots) assert.ok(d.x >= l.area.l && d.x <= l.area.r && d.y >= l.area.t && d.y <= l.area.b);
});

test('line layout with a fixed domain ignores points outside it and the average line wins over the dots', () => {
  const l = lineLayout({ points: [{ date: day(0), value: 1 }, { date: day(10), value: 2 }], overlay: [{ date: day(10), value: 2 }], domain: [day(5), day(15)] });
  assert.equal(l.dots.length, 1);
  assert.equal(l.xLabels[0].x, l.area.l);
  assert.match(l.line, /^M/);
});

test('bars start at zero; null is an empty slot, a zero is a zero', () => {
  const l = barLayout({ rows: [{ label: 'a', value: 4 }, { label: 'b', value: null }, { label: 'c', value: 0 }] });
  assert.equal(l.ticks[0].v, 0);
  assert.equal(l.ticks[0].y, l.area.b);
  assert.equal(l.bars[1].empty, true);
  assert.equal(l.bars[1].segments.length, 0);
  assert.equal(l.bars[2].empty, false);
  assert.equal(l.bars[2].segments[0].h, 0);
  assert.ok(l.bars[0].segments[0].h > 0);
});

test('stacked segments sit on top of each other and the target is inside the axis', () => {
  const l = barLayout({ rows: [{ label: 'd', value: 5, segments: [{ key: 'veg', value: 3 }, { key: 'fruit', value: 2 }] }], target: 5 });
  const [veg, fruit] = l.bars[0].segments;
  assert.ok(Math.abs(veg.y - (fruit.y + fruit.h)) < 0.2, 'fruit starts where vegetables end');
  assert.ok(l.targetY >= l.area.t - 0.01);
  assert.ok(Math.abs(l.targetY - fruit.y) < 0.2, 'a total of 5 reaches the line at 5');
});

test('bar layout copes with nothing, all zeros and 12 or 14 rows', () => {
  assert.equal(barLayout({ rows: [] }).bars.length, 0);
  const zeros = barLayout({ rows: [{ label: 'a', value: 0 }, { label: 'b', value: 0 }] });
  for (const t of zeros.ticks) assert.ok(Number.isFinite(t.y));
  const rows = Array.from({ length: 14 }, (_, i) => ({ label: String(i + 1), value: i }));
  const l = barLayout({ rows });
  assert.ok(l.bars.every((b) => b.x >= l.area.l && b.x + b.w <= l.area.r + 0.01));
});

test('labels never crowd and always include the newest', () => {
  assert.deepEqual(labelIndexes(14, 7), [1, 3, 5, 7, 9, 11, 13]);
  assert.deepEqual(labelIndexes(3, 7), [0, 1, 2]);
  assert.deepEqual(labelIndexes(0, 7), []);
  assert.equal(labelIndexes(400, 7).at(-1), 399);
  assert.equal(shortDate('2026-03-05'), '5 Mar');
});

test('record wording: real weight beats the estimate, two named then "+N more"', () => {
  const entry = { exercises: [{ exerciseId: 'a', kind: 'weight' }, { exerciseId: 'b', kind: 'bodyweight' }] };
  const recs = [
    { exerciseId: 'a', name: 'Barbell Squat', type: 'kg', value: 100 },
    { exerciseId: 'a', name: 'Barbell Squat', type: 'e1rm', value: 125 },
  ];
  assert.equal(newRecordSummary(recs, entry), 'New record: Barbell Squat 100 kg');
  assert.equal(newRecordSummary([recs[1]], entry), 'New record: Barbell Squat est. 125 kg');
  const many = [recs[0], { exerciseId: 'b', name: 'Push-Ups', type: 'reps', value: 20 }, { exerciseId: 'b', name: 'Push-Ups', type: 'kg', value: 10 }];
  assert.equal(newRecordSummary(many, entry), 'New records: Barbell Squat 100 kg, Push-Ups 20 reps +1 more');
  assert.equal(newRecordSummary([], entry), '');
  assert.equal(recordValue('seconds', 90), '1:30');
  assert.equal(recordValue('kg', 10, 'bodyweight'), '+10 kg');
});

test('count charts only get whole-number ticks', () => {
  const l = barLayout({ rows: [{ label: 'a', value: 2 }, { label: 'b', value: 1 }], integer: true });
  assert.deepEqual(l.ticks.map((t) => t.v), [0, 1, 2]);
  const big = barLayout({ rows: [{ label: 'a', value: 37 }], integer: true });
  assert.ok(big.ticks.every((t) => Number.isInteger(t.v)));
});

test('a line chart over two years labels its ends with the year', () => {
  const l = lineLayout({ points: [{ date: '2025-10-14', value: 80 }, { date: '2026-12-14', value: 79 }] });
  assert.deepEqual(l.xLabels.map((x) => x.text), ['Oct 2025', 'Dec 2026']);
});
