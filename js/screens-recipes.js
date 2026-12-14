// Recipes: the editor and the "how much did you eat" screen. A recipe is logged as one diary entry per
// ingredient (see recipes.js), so fruit, vegetables and protein stay countable.

import { MEALS, PORTION_G, mealLabel, newId, nowIso, round1, tombstone, toNum, visible } from './model.js';
import { entriesFromRecipe, ingredientFromFood, recipeTotals, rescaleIngredient, validateRecipe } from './recipes.js';
import { confirmDialog, fill, h, toast } from './ui.js';
import { SCREENS, app, field, finishToHome, fmt, go, header, render, selectEl, showErrors, store } from './shell.js';

const NO_ROOM = 'This phone has no room left to save. Nothing was changed.';

/** "4 servings · 320 kcal per serving", for lists. */
export function recipeMeta(recipe) {
  const { perServing } = recipeTotals(recipe);
  const n = toNum(recipe.servings) || 1;
  return `${fmt(n)} serving${n === 1 ? '' : 's'} · ${Math.round(perServing.kcal)} kcal per serving`;
}

/** Portions of fruit and of vegetables, and protein, for `factor` of the whole recipe. */
function portionFigures(recipe, factor) {
  let fruit = 0;
  let veg = 0;
  for (const i of recipe.ingredients || []) {
    if (i.group === 'fruit') fruit += toNum(i.grams) || 0;
    if (i.group === 'vegetables') veg += toNum(i.grams) || 0;
  }
  const t = recipeTotals(recipe).total;
  return {
    fruit: round1((fruit * factor) / PORTION_G),
    veg: round1((veg * factor) / PORTION_G),
    protein: round1(t.protein * factor),
    kcal: Math.round(t.kcal * factor),
  };
}

// ---------- editor ----------

SCREENS.recipe = (params) => {
  const existing = params.id ? visible(store.getLibrary().recipes).find((r) => r.id === params.id) : null;
  if (params.id && !existing) {
    queueMicrotask(() => { app.stack.pop(); render(); });
    return h('div', { class: 'screen' });
  }
  if (!params.work) {
    // Edits happen on a copy kept in the params, so they survive a trip to the food picker.
    const draft = existing ? JSON.parse(JSON.stringify(existing)) : { id: newId(), name: '', servings: '', method: '', ingredients: [] };
    params.work = { draft, bases: draft.ingredients.slice(), initial: JSON.stringify(draft) };
  }
  const work = params.work;
  const isNew = !existing;
  app.guard = () => JSON.stringify(work.draft) !== work.initial;
  const patch = (p) => { work.draft = { ...work.draft, ...p }; };

  const nameInput = h('input', { id: 'name', type: 'text', autocomplete: 'off', maxlength: '80', placeholder: 'e.g. Lentil soup', value: work.draft.name, onInput: (ev) => patch({ name: ev.target.value }) });
  const servingsInput = h('input', {
    id: 'servings', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'e.g. 4', value: work.draft.servings === '' ? '' : String(work.draft.servings),
    onInput: (ev) => { patch({ servings: ev.target.value }); drawTotals(); },
  });
  const method = h('textarea', { id: 'method', rows: '5', class: 'prose', placeholder: 'Optional: how to make it', value: work.draft.method || '', onInput: (ev) => patch({ method: ev.target.value }) });
  const totals = h('section', { class: 'card', 'aria-label': 'Totals per serving' });
  const ingBox = h('div', {});

  function drawTotals() {
    const servings = toNum(work.draft.servings);
    if (!work.draft.ingredients.length || !servings) {
      return fill(totals, h('h2', {}, 'Per serving'), h('p', { class: 'hint' }, 'Add ingredients and the number of servings to see the totals.'));
    }
    const f = portionFigures(work.draft, 1 / servings);
    fill(totals,
      h('h2', {}, 'Per serving'),
      h('p', { class: 'preview' }, `Fruit ${fmt(f.fruit)} · vegetables ${fmt(f.veg)} portions · protein ${fmt(f.protein)} g`),
      h('p', { class: 'hint' }, `${f.kcal} kcal`));
  }

  function drawIngredients() {
    const items = work.draft.ingredients;
    fill(ingBox,
      items.length
        ? h('ul', { class: 'list' }, items.map((item, i) =>
          h('li', { class: 'ing-row' },
            h('div', { class: 'ing-name' }, h('span', { class: 'row-name' }, item.name)),
            h('input', {
              id: `ing${i}`, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: String(item.grams),
              'aria-label': `${item.name}: grams in the whole recipe`,
              onInput: (ev) => {
                const g = toNum(ev.target.value);
                ev.target.removeAttribute('aria-invalid');
                if (!g) return;
                const next = work.draft.ingredients.slice();
                next[i] = rescaleIngredient(work.bases[i], g);
                patch({ ingredients: next });
                drawTotals();
              },
              onChange: (ev) => {
                // Bad text is put back. The base stays the line as it was opened: rescaling from a rounded
                // line would lose values for good after a mistyped amount (300 -> 3 -> 300).
                ev.target.value = String(work.draft.ingredients[i].grams);
              },
            }),
            h('span', { class: 'unit' }, 'g'),
            h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': `Remove ${item.name}`, onClick: () => removeIngredient(i) }, '✕'))))
        : h('p', { class: 'empty' }, 'No ingredients yet.'));
  }

  async function removeIngredient(i) {
    const item = work.draft.ingredients[i];
    if (!(await confirmDialog({ title: `Remove ${item.name}?`, message: 'It is taken out of this recipe.', confirmLabel: 'Remove', danger: true }))) return;
    work.bases = work.bases.filter((_, k) => k !== i);
    patch({ ingredients: work.draft.ingredients.filter((_, k) => k !== i) });
    drawIngredients();
    drawTotals();
    document.getElementById('ingredients')?.focus();
  }

  function addIngredient() {
    const baseLen = app.stack.length; // the editor is on top: the picker and its sub-screens go above it
    const backToEditor = () => { app.stack.length = baseLen; render(); };
    go('add', {
      pick: {
        onPick: (food, grams) => {
          const item = ingredientFromFood(food, grams);
          work.bases = [...work.bases, item];
          patch({ ingredients: [...work.draft.ingredients, item] });
          backToEditor();
        },
        back: backToEditor,
      },
    });
  }

  async function save() {
    const errors = validateRecipe(work.draft);
    if (!showErrors(errors, ['name', 'servings', 'ingredients'])) return;
    if (!isNew && !(await confirmDialog({ title: 'Save changes to this recipe?', message: 'Meals you already logged are not changed.', confirmLabel: 'Save' }))) return;
    const now = nowIso();
    const rec = {
      ...work.draft,
      name: work.draft.name.trim(),
      servings: toNum(work.draft.servings),
      method: String(work.draft.method || '').trim(),
      createdAt: work.draft.createdAt || now,
      updatedAt: now,
    };
    if (!store.putRecord('recipes', rec)) return toast(NO_ROOM);
    app.guard = null;
    toast('Recipe saved.');
    app.stack.pop();
    render();
  }

  async function remove() {
    if (!(await confirmDialog({ title: `Delete “${existing.name}”?`, message: 'Meals you already logged from it are not changed.', confirmLabel: 'Delete', danger: true }))) return;
    if (!store.putRecord('recipes', tombstone(existing))) return toast(NO_ROOM);
    app.guard = null;
    toast('Recipe deleted.');
    app.stack.pop();
    render();
  }

  drawIngredients();
  drawTotals();
  return h('div', { class: 'screen' },
    header(isNew ? 'New recipe' : 'Edit recipe'),
    field({ id: 'name', label: 'Name', control: nameInput }),
    field({ id: 'servings', label: 'Servings it makes', control: servingsInput }),
    h('h2', {}, 'Ingredients'),
    h('p', { class: 'hint' }, 'Grams are for the whole recipe, not per serving.'),
    ingBox,
    h('button', { type: 'button', class: 'btn wide', id: 'ingredients', onClick: addIngredient }, '+ Add ingredient'),
    h('p', { class: 'error', id: 'ingredients-err', role: 'alert' }),
    totals,
    field({ id: 'method', label: 'Method (optional)', control: method }),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn primary wide', onClick: save }, 'Save recipe'),
      !isNew ? h('button', { type: 'button', class: 'icon-btn subtle', 'aria-label': `Delete ${existing.name}`, onClick: remove }, '🗑') : null),
  );
};

// ---------- eating a recipe ----------

SCREENS.recipeEat = ({ id, date, meal }) => {
  const recipe = visible(store.getLibrary().recipes).find((r) => r.id === id);
  if (!recipe) {
    queueMicrotask(() => { app.stack.pop(); render(); });
    return h('div', { class: 'screen' });
  }
  let currentMeal = meal;
  const servingsInput = h('input', { id: 'eaten', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: '1' });
  const preview = h('p', { class: 'preview', id: 'preview', 'aria-live': 'polite' });
  const mealSelect = selectEl('meal', MEALS.map((m) => [m.id, m.label]), currentMeal);
  const addBtn = h('button', { type: 'button', class: 'btn primary wide', onClick: add }, `Add to ${mealLabel(currentMeal).toLowerCase()}`);
  mealSelect.addEventListener('change', () => { currentMeal = mealSelect.value; addBtn.textContent = `Add to ${mealLabel(currentMeal).toLowerCase()}`; });

  function drawPreview() {
    const eaten = toNum(servingsInput.value);
    if (!eaten) return (preview.textContent = 'Enter how many servings you ate.');
    const f = portionFigures(recipe, eaten / (toNum(recipe.servings) || 1));
    preview.textContent = `Protein ${fmt(f.protein)} g · fruit ${fmt(f.fruit)} · vegetables ${fmt(f.veg)} portions · ${f.kcal} kcal`;
  }
  servingsInput.addEventListener('input', drawPreview);
  drawPreview();

  const chip = (label, value) => h('button', { type: 'button', class: 'chip', onClick: () => { servingsInput.value = value; drawPreview(); } }, label);

  function add() {
    const eaten = toNum(servingsInput.value);
    if (!eaten || eaten > 100) return void showErrors({ eaten: 'Enter how many servings you ate (more than 0).' }, ['eaten']);
    const entries = entriesFromRecipe(recipe, eaten, { date, meal: currentMeal });
    if (!entries.length) return toast('This recipe has no ingredients to add.');
    if (!store.putEntries(date, entries)) return toast('This phone has no room left to save. Nothing was added.');
    toast(`Added ${fmt(eaten)} × “${recipe.name}” to ${mealLabel(currentMeal).toLowerCase()}.`);
    app.date = date;
    finishToHome('diary');
  }

  return h('div', { class: 'screen' },
    header(recipe.name),
    h('p', { class: 'sub' }, recipeMeta(recipe)),
    field({ id: 'eaten', label: 'Servings eaten', control: servingsInput }),
    h('div', { class: 'chips' }, chip('½', '0.5'), chip('1', '1'), chip('2', '2')),
    preview,
    field({ id: 'meal', label: 'Meal', control: mealSelect }),
    addBtn,
    recipe.method
      ? h('details', { class: 'method' }, h('summary', {}, 'Method'), h('p', { class: 'prose-text' }, recipe.method))
      : null,
  );
};
