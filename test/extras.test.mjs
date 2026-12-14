import test from 'node:test';
import assert from 'node:assert/strict';
import { dateStr, dayTotals, mergeDay, validateEntry } from '../js/model.js';
import { canBeIngredient, entriesFromRecipe, ingredientFromFood, recipeTotals, rescaleIngredient, validateRecipe } from '../js/recipes.js';
import { addWater, fastProgress, finishFast, formatElapsed, validateFast, waterMl } from '../js/daily.js';

const lentils = { id: 'l', name: 'Lentils', group: 'legumes', per100: { kcal: 350, protein: 24, carbs: 60, fat: 1 } };
const carrot = { id: 'c', name: 'Carrot', group: 'vegetables', per100: { kcal: 40, protein: 1, carbs: 9, fat: 0 } };
const soup = { id: 'r', name: 'Soup', servings: 4, ingredients: [ingredientFromFood(lentils, 300), ingredientFromFood(carrot, 320)] };
const at = { date: '2026-11-02', meal: 'dinner' };

test('eating one serving logs each ingredient scaled, so food groups stay right', () => {
  const list = entriesFromRecipe(soup, 1, at);
  assert.equal(list.length, 2);
  assert.equal(list[0].grams, 75);
  assert.equal(list[0].kcal, 262.5);
  assert.equal(dayTotals(list).vegPortions, 1);
  for (const e of list) {
    assert.deepEqual(validateEntry(e), {});
    assert.equal(e.recipeName, 'Soup');
  }
  assert.notEqual(list[0].id, entriesFromRecipe(soup, 1, at)[0].id);
});

test('half and several servings scale; none or nonsense logs nothing', () => {
  assert.equal(entriesFromRecipe(soup, '0,5', at)[1].grams, 40);
  assert.equal(entriesFromRecipe(soup, 4, at)[0].grams, 300);
  for (const bad of [0, -1, 'x', '']) assert.deepEqual(entriesFromRecipe(soup, bad, at), []);
});

test('a tiny ingredient still gives a valid entry', () => {
  const r = { ...soup, servings: 10, ingredients: [ingredientFromFood(carrot, 0.2)] };
  assert.deepEqual(validateEntry(entriesFromRecipe(r, 1, at)[0]), {});
});

test('recipe totals and per serving', () => {
  const t = recipeTotals(soup);
  assert.equal(t.total.kcal, 1178);
  assert.equal(t.perServing.kcal, 294.5);
  assert.equal(recipeTotals({ servings: 0, ingredients: [] }).perServing.kcal, 0);
});

test('changing an ingredient weight scales its values', () => {
  assert.equal(rescaleIngredient(soup.ingredients[0], 150).kcal, 525);
  assert.equal(rescaleIngredient(soup.ingredients[0], 'x').grams, 300);
});

test('a recipe needs a name, servings and an ingredient', () => {
  assert.deepEqual(Object.keys(validateRecipe({ name: ' ', servings: '0', ingredients: [] })), ['name', 'servings', 'ingredients']);
  assert.deepEqual(validateRecipe(soup), {});
  assert.equal(canBeIngredient({ ...lentils, incomplete: true }), false);
  assert.equal(canBeIngredient(lentils), true);
});

test('water adds up in one record per day and never goes below zero', () => {
  const a = addWater([], '2026-11-02', 250, '2026-11-02T08:00:00.000Z');
  const b = addWater([a], '2026-11-02', 250, '2026-11-02T09:00:00.000Z');
  assert.equal(b.id, a.id);
  assert.equal(b.ml, 500);
  assert.equal(b.createdAt, a.createdAt);
  assert.equal(addWater([b], '2026-11-02', -2000).ml, 0);
  assert.equal(waterMl([{ ...b, deleted: true }]), 0);
  assert.equal(waterMl(mergeDay({ date: '2026-11-02', entries: [a] }, { date: '2026-11-02', entries: [b] }).entries), 500);
});

test('fasting time comes from timestamps', () => {
  const fast = { startedAt: '2026-11-01T20:00:00.000Z', targetH: 16 };
  const p = fastProgress(fast, Date.parse('2026-11-02T08:30:00.000Z'));
  assert.equal(formatElapsed(p.ms), '12 h 30 min');
  assert.equal(p.percent, 78);
  assert.equal(p.reached, false);
  assert.equal(fastProgress(fast, Date.parse('2026-11-02T12:00:00.000Z')).reached, true);
  assert.equal(fastProgress({ startedAt: 'x' }).ms, 0);
  assert.equal(fastProgress(fast, Date.parse('2026-11-01T19:00:00.000Z')).ms, 0);
});

test('a finished fast belongs to the local day it ended', () => {
  const end = '2026-11-02T12:00:00.000Z';
  const e = finishFast({ startedAt: '2026-11-01T20:00:00.000Z', targetH: null }, end);
  assert.equal(e.date, dateStr(new Date(end)));
  assert.equal(e.type, 'fast');
  assert.equal(e.targetH, null);
});

test('impossible fast times are refused', () => {
  const now = Date.parse('2026-11-02T12:00:00.000Z');
  const ok = ['2026-11-01T20:00:00.000Z', '2026-11-02T11:00:00.000Z'];
  assert.equal(validateFast(...ok, now), '');
  assert.notEqual(validateFast(ok[1], ok[0], now), '');
  assert.notEqual(validateFast(ok[0], '2026-11-03T00:00:00.000Z', now), '');
  assert.notEqual(validateFast('', ok[1], now), '');
  assert.notEqual(validateFast('2026-10-01T00:00:00.000Z', ok[1], now), '');
});

// ---------- local time handling (runs in whatever zone the machine uses) ----------
import { clockLabel, fastTargetText, fromLocalInput, toLocalInput } from '../js/daily.js';

test('datetime-local text round-trips through UTC for every quarter hour of two days', () => {
  for (let i = 0; i < 2 * 96; i++) {
    const d = new Date(2026, 5, 10, 0, i * 15);
    const text = toLocalInput(d.toISOString());
    assert.equal(toLocalInput(fromLocalInput(text)), text);
  }
});

test('midnight belongs to the new day, and 23:59 to the old one', () => {
  assert.equal(fromLocalInput('2026-11-06T00:00'), new Date(2026, 10, 6, 0, 0).toISOString());
  assert.equal(toLocalInput(new Date(2026, 10, 5, 23, 59).toISOString()), '2026-11-05T23:59');
});

test('empty or malformed input is refused, never NaN', () => {
  for (const bad of ['', null, undefined, 'x', '2026-13-01T10:00', '2026-02-30T10:00', '2026-11-05 10:00', '2026-11-05T25:00']) {
    assert.equal(fromLocalInput(bad), null, String(bad));
  }
  assert.equal(toLocalInput('nonsense'), '');
});

test('times skipped by a clock change are refused, repeated ones accepted (only checked in zones with daylight saving)', () => {
  const pad = (n) => String(n).padStart(2, '0');
  const wall = (d, h, m) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(h)}:${pad(m)}`;
  let forward = null;
  let backward = null;
  for (let h = 0; h < 366 * 24; h++) {
    const t = new Date(2026, 0, 1, h, 0);
    const next = new Date(t.getTime() + 3600000);
    if (next.getTimezoneOffset() < t.getTimezoneOffset()) forward = forward || t;
    if (next.getTimezoneOffset() > t.getTimezoneOffset()) backward = backward || t;
  }
  if (forward) assert.equal(fromLocalInput(wall(forward, forward.getHours() + 1, 30)), null, 'that wall-clock time never happened');
  if (backward) {
    const text = wall(backward, backward.getHours(), 30); // happens twice: the first one is used
    const iso = fromLocalInput(text);
    assert.ok(iso);
    assert.equal(toLocalInput(iso), text);
  }
});

test('clock labels name the day only when it is not today', () => {
  const now = new Date(2026, 10, 5, 12, 0);
  assert.equal(clockLabel(new Date(2026, 10, 5, 14, 5).toISOString(), now), '14:05');
  assert.equal(clockLabel(new Date(2026, 10, 6, 4, 30).toISOString(), now), 'tomorrow 04:30');
  assert.equal(clockLabel(new Date(2026, 10, 4, 22, 0).toISOString(), now), 'yesterday 22:00');
  assert.match(clockLabel(new Date(2026, 10, 9, 8, 30).toISOString(), now), /^\w{3} 08:30$/);
});

test('the fast target text gives the target and when it is reached, across midnight', () => {
  const fast = { startedAt: new Date(2026, 10, 5, 20, 0).toISOString(), targetH: 16 };
  assert.equal(fastTargetText(fast, new Date(2026, 10, 5, 22, 0)), '16 h at tomorrow 12:00');
  assert.equal(fastTargetText(fast, new Date(2026, 10, 6, 13, 0)), '16 h, reached at 12:00');
  assert.equal(fastTargetText({ ...fast, targetH: null }), '');
});
