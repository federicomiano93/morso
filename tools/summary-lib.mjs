// Weekly summary of the diary: pure logic (no files, no network), so it can be tested with invented data.
// Weeks run Monday to Sunday and are named like ISO weeks (2026-W45).

import { GROUPS, PORTION_G, addDays, dayTotals, round1, toNum, visible } from '../js/model.js';
import { formatSet, workoutStats } from '../js/workout.js';

/** Targets agreed with Federico. Portions are 80 g. */
export const TARGETS = { fruitVeg: 5, fruit: 2, vegetables: 3 };

/** With fewer logged days than this, averages are shown but nothing is called low. */
export const MIN_DAYS_TO_JUDGE = 3;

// ---------- weeks ----------

const utc = (date) => new Date(`${date}T00:00:00Z`);
const weekdayIndex = (date) => (utc(date).getUTCDay() + 6) % 7; // Monday = 0

export const weekStart = (date) => addDays(date, -weekdayIndex(date));

export function weekId(date) {
  // The ISO year of a week is the year of its Thursday.
  const thursday = addDays(weekStart(date), 3);
  const year = thursday.slice(0, 4);
  const firstThursday = addDays(weekStart(`${year}-01-04`), 3);
  const n = Math.round((utc(thursday) - utc(firstThursday)) / (7 * 86400000)) + 1;
  return `${year}-W${String(n).padStart(2, '0')}`;
}

export const weekDates = (start) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

const dayName = (date) => utc(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---------- helpers ----------

const sum = (list) => list.reduce((a, b) => a + b, 0);
const avg = (list) => (list.length ? sum(list) / list.length : null);
const r1 = (n) => (n === null ? null : round1(n));
const r0 = (n) => (n === null ? null : Math.round(n));
const ofType = (entries, type) => visible(entries).filter((e) => (e.type || 'food') === type);
const hoursBetween = (a, b) => {
  const h = (Date.parse(b) - Date.parse(a)) / 3600000;
  return Number.isFinite(h) && h > 0 ? h : 0;
};

// ---------- one week ----------

/**
 * @param {string} start  Monday of the week
 * @param {Map<string, {entries: object[]}>} days  day files by date
 * @param {string} today  local date; later days are "to come", not "missing"
 */
export function summariseWeek(start, days, today) {
  const dates = weekDates(start);
  const past = dates.filter((d) => d <= today);
  const all = dates.flatMap((d) => (days.get(d) ? visible(days.get(d).entries) : []));

  const foodDays = [];
  for (const date of dates) {
    const entries = ofType(days.get(date)?.entries, 'food');
    if (!entries.length || date > today) continue; // a meal planned for later is not eaten yet
    const t = dayTotals(entries);
    foodDays.push({
      date,
      entries,
      ...t,
      // Unrounded portions, so that 4.96 is never shown as having reached 5.
      fruitP: (t.byGroup.fruit || 0) / PORTION_G,
      vegP: (t.byGroup.vegetables || 0) / PORTION_G,
      meals: new Set(entries.map((e) => e.meal)).size,
    });
  }
  const logged = new Set(foodDays.map((d) => d.date));
  const food = foodDays.flatMap((d) => d.entries);
  const fruitVeg = foodDays.map((d) => d.fruitP + d.vegP);
  const fruit = avg(foodDays.map((d) => d.fruitP));
  const vegetables = avg(foodDays.map((d) => d.vegP));
  // Only finished days with more than one meal can say that something is low.
  const whole = foodDays.filter((d) => d.date < today && d.meals >= 2);
  const enough = whole.length >= MIN_DAYS_TO_JUDGE;

  const names = (group) => [...new Set(food.filter((e) => e.group === group).map((e) => e.name))].sort((a, b) => a.localeCompare(b));
  const groups = GROUPS.map((g) => {
    const perDay = foodDays.map((d) => d.byGroup[g.id] || 0);
    return { id: g.id, label: g.label, days: perDay.filter((x) => x > 0).length, gramsPerDay: r0(avg(perDay)) || 0, foods: names(g.id) };
  });

  const weights = ofType(all, 'weight').map((e) => ({ date: e.date, kg: toNum(e.kg) })).filter((e) => e.kg).sort((a, b) => a.date.localeCompare(b.date));
  const water = ofType(all, 'water').map((e) => toNum(e.ml) || 0).filter((ml) => ml > 0);
  const fasts = ofType(all, 'fast').map((e) => hoursBetween(e.startedAt, e.endedAt)).filter((x) => x > 0);
  const protein = avg(foodDays.map((d) => d.protein));
  const weightKg = r1(avg(weights.map((w) => w.kg)));

  return {
    id: weekId(start),
    start,
    end: dates[6],
    inProgress: dates[6] >= today,
    loggedDays: foodDays.length,
    pastDays: past.length,
    // Today may simply not be logged yet, so it is never reported as missing.
    missing: past.filter((d) => d !== today && !logged.has(d)),
    incomplete: foodDays.filter((d) => d.meals < 2).map((d) => d.date),
    enough,
    fruit: r1(fruit),
    vegetables: r1(vegetables),
    fruitVeg: r1(avg(fruitVeg)),
    daysOnTarget: fruitVeg.filter((p) => p >= TARGETS.fruitVeg).length,
    lowFruit: enough && avg(whole.map((d) => d.fruitP)) < TARGETS.fruit,
    lowVegetables: enough && avg(whole.map((d) => d.vegP)) < TARGETS.vegetables,
    protein: r0(protein),
    proteinPerKg: protein !== null && weightKg ? r1(protein / weightKg) : null,
    kcal: r0(avg(foodDays.map((d) => d.kcal))),
    carbs: r0(avg(foodDays.map((d) => d.carbs))),
    fat: r0(avg(foodDays.map((d) => d.fat))),
    entries: food.length,
    estimatedPct: food.length ? Math.round((food.filter((e) => e.estimate).length / food.length) * 100) : 0,
    groups,
    workouts: summariseWorkouts(ofType(all, 'workout')),
    weight: weights.length ? { avg: weightKg, first: weights[0], last: weights[weights.length - 1], count: weights.length } : null,
    water: water.length ? { avgMl: r0(avg(water)), days: water.length } : null,
    fasts: fasts.length ? { count: fasts.length, avgH: r1(avg(fasts)), longestH: r1(Math.max(...fasts)) } : null,
  };
}

// ---------- workouts ----------

/** The set that says most about the day: longest time, or most weight and then most reps. */
function bestSet(kind, sets) {
  const score = (s) => (kind === 'time' ? [toNum(s.seconds) || 0, 0] : [toNum(s.kg) || 0, toNum(s.reps) || 0]);
  return sets.reduce((best, s) => {
    if (!best) return s;
    const [a1, a2] = score(s);
    const [b1, b2] = score(best);
    return a1 > b1 || (a1 === b1 && a2 > b2) ? s : best;
  }, null);
}

function summariseWorkouts(entries) {
  const musclesSets = {};
  const list = entries
    .slice()
    .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)))
    .map((w) => {
      const stats = workoutStats(w);
      const exercises = (w.exercises || []).map((x) => {
        const work = (x.sets || []).filter((s) => s.type !== 'warmup');
        musclesSets[x.muscle || 'other'] = (musclesSets[x.muscle || 'other'] || 0) + work.length;
        const best = bestSet(x.kind, work);
        return { name: x.name, sets: work.length, best: best ? formatSet(best, x.kind) : 'warm-up only' };
      });
      return { date: w.date, name: w.name || 'Workout', minutes: stats.durationMin, sets: stats.sets, volume: Math.round(stats.volume), exercises };
    });
  return {
    count: list.length,
    minutes: sum(list.map((w) => w.minutes)),
    sets: sum(list.map((w) => w.sets)),
    volume: sum(list.map((w) => w.volume)),
    muscles: Object.entries(musclesSets).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]),
    list,
  };
}

// ---------- all weeks ----------

/** Summaries of every week from the first to the last day with data, newest first. Empty weeks are skipped. */
export function summariseAll(days, today) {
  const dates = [...days.keys()].filter((d) => visible(days.get(d).entries).length).sort();
  if (!dates.length) return [];
  const weeks = [];
  for (let s = weekStart(dates[0]); s <= dates[dates.length - 1]; s = addDays(s, 7)) {
    const w = summariseWeek(s, days, today);
    const hasData = w.loggedDays || w.workouts.count || w.weight || w.water || w.fasts;
    if (hasData) weeks.push(w);
  }
  return weeks.reverse();
}

// ---------- text ----------

const dash = (v, unit = '') => (v === null || v === undefined ? '–' : `${v}${unit}`);
// Names are typed by hand or come from Open Food Facts: keep them from breaking the tables.
const clean = (s) => String(s).replace(/[\s|]+/g, ' ').trim();

/** `prev` is the summary of the calendar week before, or null when nothing was logged then. */
export function weekMarkdown(w, prev) {
  const flag = (low, target) => (!w.enough ? 'too few whole days to judge' : low ? `**LOW** (target ${target})` : `ok (target ${target})`);
  const row = (label, now, before, note = '') => `| ${label} | ${now} | ${before} | ${note} |`;
  const p = (key, unit) => dash(prev && prev.loggedDays ? prev[key] : null, unit);
  const out = [
    `# Week ${w.id} (${dayName(w.start)} – ${dayName(w.end)} ${w.end.slice(0, 4)})`,
    '',
    w.inProgress ? '_Week still in progress: the numbers will change._\n' : null,
    `Food logged on **${w.loggedDays} of ${w.pastDays}** days. Averages are per logged day.`,
    w.missing.length ? `Not logged (unknown, do NOT read as fasting): ${w.missing.map(dayName).join(', ')}.` : null,
    w.incomplete.length ? `Possibly incomplete (a single meal logged): ${w.incomplete.map(dayName).join(', ')}.` : null,
    '',
  ];
  if (w.loggedDays) {
    out.push(
      '## Food',
      '',
      '| Per logged day | This week | Week before | |',
      '|---|---|---|---|',
      row('Fruit (80 g portions)', dash(w.fruit), p('fruit'), flag(w.lowFruit, `≥ ${TARGETS.fruit}`)),
      row('Vegetables (80 g portions)', dash(w.vegetables), p('vegetables'), flag(w.lowVegetables, `≥ ${TARGETS.vegetables}`)),
      row('Fruit + vegetables', dash(w.fruitVeg), p('fruitVeg'), `${w.daysOnTarget} of ${w.loggedDays} days reached ${TARGETS.fruitVeg}`),
      row('Protein', dash(w.protein, ' g'), p('protein', ' g'), w.proteinPerKg ? `${w.proteinPerKg} g per kg of body weight` : ''),
      '',
      '### Food groups',
      '',
      '| Group | Days eaten | g per day | Foods |',
      '|---|---|---|---|',
      ...w.groups.map((g) => `| ${g.label} | ${g.days} | ${g.gramsPerDay} | ${g.foods.map(clean).join(', ') || '–'} |`),
      '',
      `${w.estimatedPct}% of the ${w.entries} entries are estimates.`,
      '',
    );
  }
  const k = w.workouts;
  out.push('## Workouts', '');
  if (k.count) {
    const pk = prev ? prev.workouts : null;
    out.push(
      `${k.count} workout${k.count === 1 ? '' : 's'}, ${k.minutes} min, ${k.sets} working sets, ${k.volume} kg lifted in total` +
        (pk && pk.count ? ` (week before: ${pk.count}, ${pk.minutes} min, ${pk.sets} sets, ${pk.volume} kg).` : '.'),
      '',
      `Working sets per muscle: ${k.muscles.map(([m, n]) => `${m} ${n}`).join(', ') || '–'}.`,
      '',
    );
    for (const x of k.list) {
      out.push(`- **${dayName(x.date)} · ${clean(x.name)}** (${x.minutes} min)`);
      for (const e of x.exercises) out.push(`  - ${clean(e.name)}: ${e.sets} set${e.sets === 1 ? '' : 's'}, best ${e.best}`);
    }
    out.push('');
  } else out.push('None logged.', '');

  const body = [
    w.weight ? `- Weight: average ${w.weight.avg} kg over ${w.weight.count} weigh-in${w.weight.count === 1 ? '' : 's'}${prev && prev.weight ? ` (week before ${prev.weight.avg} kg)` : ''}.` : null,
    w.water ? `- Water: average ${w.water.avgMl} ml on the ${w.water.days} day${w.water.days === 1 ? '' : 's'} recorded.` : null,
    w.fasts ? `- Fasts: ${w.fasts.count}, average ${w.fasts.avgH} h, longest ${w.fasts.longestH} h.` : null,
  ].filter(Boolean);
  if (body.length) out.push('## Body', '', ...body, '');
  if (w.loggedDays) {
    out.push('## Calories (background information)', '', `Average ${w.kcal} kcal, carbs ${w.carbs} g, fat ${w.fat} g per logged day${prev && prev.loggedDays ? ` (week before ${prev.kcal} kcal)` : ''}.`, '');
  }
  return out.filter((l) => l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

export function indexMarkdown(weeks) {
  return [
    '# Weekly summaries',
    '',
    'Generated by `npm run summary` in the app repository: do not edit. One row per week, newest first; details are in',
    'the file with the same name. Averages are per logged day; portions are 80 g. Weeks with few logged days are weak evidence.',
    '',
    '| Week | Starts | Days logged | Fruit | Vegetables | Days with 5+ | Protein g | Workouts | Sets | Weight kg | Kcal |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...weeks.map((w) => `| [${w.id}](${w.id}.md)${w.inProgress ? ' (in progress)' : ''} | ${w.start} | ${w.loggedDays}/${w.pastDays} | ${dash(w.fruit)} | ${dash(w.vegetables)} | ${w.loggedDays ? w.daysOnTarget : '–'} | ${dash(w.protein)} | ${w.workouts.count} | ${w.workouts.sets} | ${w.weight ? w.weight.avg : '–'} | ${dash(w.kcal)} |`),
    '',
  ].join('\n');
}

/** Every file to write: name -> text. */
export function renderAll(days, today) {
  const weeks = summariseAll(days, today);
  const byStart = new Map(weeks.map((w) => [w.start, w]));
  const files = new Map();
  if (!weeks.length) return files;
  files.set('index.md', indexMarkdown(weeks));
  for (const w of weeks) files.set(`${w.id}.md`, weekMarkdown(w, byStart.get(addDays(w.start, -7)) || null));
  return files;
}
