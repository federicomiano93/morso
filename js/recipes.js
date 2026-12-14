// Recipes: pure logic. A recipe holds its ingredients with totals for the whole dish; eating it logs one
// entry per ingredient scaled to the portion, so fruit, vegetables and the other groups stay countable.

import { newId, nowIso, round1, scaleNutrients, toNum, validateFood } from './model.js';

const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat'];

/** An ingredient line from a library food and its weight in the whole recipe. */
export function ingredientFromFood(food, grams) {
  return {
    foodId: food.id || null,
    name: food.name,
    group: food.group,
    grams: round1(toNum(grams) || 0),
    ...scaleNutrients(food.per100, grams),
    estimate: false,
  };
}

/** Change the weight of an ingredient; its values scale with it. */
export function rescaleIngredient(item, grams) {
  const old = toNum(item.grams);
  const next = toNum(grams);
  if (!old || !next) return item;
  const out = { ...item, grams: round1(next) };
  for (const n of NUTRIENTS) out[n] = round1(((toNum(item[n]) || 0) * next) / old);
  return out;
}

export function recipeTotals(recipe) {
  const total = { grams: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const i of recipe.ingredients || []) for (const k of Object.keys(total)) total[k] += toNum(i[k]) || 0;
  const servings = toNum(recipe.servings) || 1;
  const scaled = (f) => Object.fromEntries(Object.entries(total).map(([k, v]) => [k, round1(v * f)]));
  return { total: scaled(1), perServing: scaled(1 / servings) };
}

/** Returns { field: message }; {} when the recipe can be saved. */
export function validateRecipe(recipe) {
  const e = {};
  if (!String(recipe.name || '').trim()) e.name = 'Give the recipe a name.';
  const servings = toNum(recipe.servings);
  if (!servings || servings > 100) e.servings = 'Enter how many servings it makes (1 to 100).';
  if (!(recipe.ingredients || []).length) e.ingredients = 'Add at least one ingredient.';
  return e;
}

/** A food can be an ingredient only when its values are complete. */
export const canBeIngredient = (food) => !food.incomplete && !validateFood(food).kcal;

/** Diary entries for eating `servings` portions (0.5 is fine) of the recipe. */
export function entriesFromRecipe(recipe, servings, { date, meal, now = nowIso() }) {
  const makes = toNum(recipe.servings) || 1;
  const eaten = toNum(servings) || 0;
  if (eaten <= 0) return [];
  const f = eaten / makes;
  return (recipe.ingredients || [])
    .filter((i) => toNum(i.grams) > 0)
    .map((i) => ({
      id: newId(),
      type: 'food',
      date,
      meal,
      foodId: i.foodId || null,
      name: i.name,
      group: i.group,
      // Never 0: a pinch of something still has to be a valid entry.
      grams: Math.max(0.1, round1(i.grams * f)),
      ...Object.fromEntries(NUTRIENTS.map((n) => [n, round1((toNum(i[n]) || 0) * f)])),
      estimate: !!i.estimate,
      source: 'recipe',
      recipeId: recipe.id,
      recipeName: recipe.name,
      createdAt: now,
      updatedAt: now,
    }));
}
