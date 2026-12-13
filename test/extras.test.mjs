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
