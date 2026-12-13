# Morso data format

All diary data lives in the private repository `morso-data` as plain JSON, so Claude Code can read
it after a `git pull`. This repository (the app) never contains any of it.

```
morso-data/
  diary/YYYY-MM-DD.json   one file per day
  library.json            own foods, saved meals, own exercises, workout routines, recipes
  inbox/*.json            entries proposed by Claude; the app imports them on opening, then deletes the file
```

Every record has a unique `id`. The app merges by `id` and the newest `updatedAt` wins, so retries and
repeated imports never duplicate an entry. A deletion is kept as `"deleted": true` (a tombstone) so it
syncs too; readers must skip records with `deleted: true`.

## `diary/YYYY-MM-DD.json`

```json
{
  "version": 1,
  "date": "2026-11-02",
  "entries": [
    {
      "id": "…",
      "type": "food",
      "date": "2026-11-02",
      "meal": "breakfast",
      "foodId": "starter-banana",
      "name": "Banana",
      "group": "fruit",
      "grams": 120,
      "kcal": 106.8,
      "protein": 1.3,
      "carbs": 27.6,
      "fat": 0.4,
      "estimate": false,
      "source": "app",
      "createdAt": "2026-11-02T08:01:00.000Z",
      "updatedAt": "2026-11-02T08:01:00.000Z"
    }
  ]
}
```

- `type` says what kind of entry it is: `food` (below), `workout`, `weight`, `water` or `fast` (next
  sections). An entry without a type is food. Readers must ignore types they do not know.
- `meal`: `breakfast`, `lunch`, `dinner`, `snacks`.
- `group`: `fruit`, `vegetables`, `legumes`, `meat`, `fish`, `eggs`, `dairy`, `starches`, `nuts_seeds`,
  `fats_oils`, `sweets`, `drinks`, `other`.
- `grams`, `kcal`, `protein`, `carbs`, `fat` are the totals for the whole portion, not per 100 g.
- `estimate`: `true` when the amount or values are a guess (everything Claude proposes starts as one).
- `source`: `app`, `claude`, `copy` (copied from another day) or `saved-meal`.
- `recipeId`, `recipeName`: only on entries logged from a recipe (`source: "recipe"`). A recipe is logged as one
  entry per ingredient, already scaled to the portion eaten, so food groups stay correct.
- Times are UTC ISO strings; `date` is the local calendar day.

### Workout entries

```json
{
  "id": "…", "type": "workout", "date": "2026-11-05", "name": "Push day", "routineId": "…",
  "startedAt": "2026-11-05T17:00:00.000Z", "endedAt": "2026-11-05T18:05:00.000Z", "note": "",
  "exercises": [
    { "exerciseId": "cat-Barbell_Squat", "name": "Barbell Squat", "muscle": "quadriceps", "kind": "weight",
      "restSec": 120, "note": "",
      "sets": [ { "type": "warmup", "kg": 40, "reps": 10, "seconds": null },
                { "type": "normal", "kg": 80, "reps": 8, "seconds": null } ] }
  ],
  "source": "app", "createdAt": "…", "updatedAt": "…"
}
```

- `kind` says what a set records: `weight` (`kg` + `reps`), `bodyweight` (`reps`, and `kg` only for added weight)
  or `time` (`seconds`). Fields that do not apply are `null`.
- Only completed sets are saved. `warmup` sets do not count towards volume or records.
- `exerciseId` starts with `cat-` for the built-in catalogue; own exercises have a random id.
- `date` is the local day the workout started. `routineId` is `null` for a workout started empty.

### Weight, water and fasts

```json
{ "id": "weight-2026-11-05", "type": "weight", "date": "2026-11-05", "kg": 78.4, "createdAt": "…", "updatedAt": "…" }
{ "id": "water-2026-11-05", "type": "water", "date": "2026-11-05", "ml": 1500, "createdAt": "…", "updatedAt": "…" }
{ "id": "…", "type": "fast", "date": "2026-11-05", "startedAt": "…", "endedAt": "…", "targetH": 16, "createdAt": "…", "updatedAt": "…" }
```

Weight and water have one record per day, with the date in the id. A fast is stored on the local day it ended;
`targetH` may be `null`. A workout or fast still in progress stays on the phone and is not synced.

## `library.json`

```json
{
  "version": 1,
  "foods": [
    { "id": "…", "name": "Wholemeal bread", "group": "starches",
      "per100": { "kcal": 247, "protein": 13, "carbs": 41, "fat": 3.4 },
      "servingG": 35, "servingLabel": "slice", "barcode": null,
      "source": "own", "favourite": false, "lastUsed": null,
      "createdAt": "…", "updatedAt": "…" }
  ],
  "meals": [
    { "id": "…", "name": "Usual breakfast",
      "items": [ { "foodId": null, "name": "Oats", "group": "starches", "grams": 50,
                   "kcal": 195, "protein": 8.5, "carbs": 33, "fat": 3.5, "estimate": false } ],
      "createdAt": "…", "updatedAt": "…" }
  ]
}
```

The other lists follow the same rules (unique `id`, `createdAt`, `updatedAt`, tombstones):

```json
{
  "exercises": [ { "id": "…", "name": "Landmine press", "muscle": "shoulders", "equipment": "barbell", "kind": "weight" } ],
  "routines": [ { "id": "…", "name": "Push day",
    "exercises": [ { "exerciseId": "…", "name": "…", "muscle": "…", "kind": "weight", "restSec": 120, "note": "", "targetsAt": "2026-11-01T09:00:00.000Z",
                     "sets": [ { "type": "normal", "kg": 80, "reps": 8, "seconds": null } ] } ] } ],
  "recipes": [ { "id": "…", "name": "Lentil soup", "servings": 4, "method": "",
    "ingredients": [ { "foodId": null, "name": "Lentils", "group": "legumes", "grams": 300,
                       "kcal": 1050, "protein": 72, "carbs": 180, "fat": 3, "estimate": false } ] } ]
}
```

Set values in a routine are targets and may be `null`. `targetsAt` is when an exercise's targets last changed
(or `null`): they are suggested in the next workout only if they are newer than the last session. Ingredient values are totals for the whole recipe.

`source` of a food: `starter` (built-in approximate values), `own` (typed in), `off` (from Open Food Facts,
checked by the user before saving).

## `inbox/*.json` and "Paste from Claude"

Claude writes entries in this shape (a list, or `{ "entries": [ … ] }`; a fenced code block is fine for pasting):

```json
[
  { "date": "2026-11-02", "meal": "dinner", "name": "Restaurant carbonara", "group": "starches",
    "grams": 400, "kcal": 850, "protein": 32, "carbs": 90, "fat": 38, "estimate": true }
]
```

Required: `meal`, `name`, `grams` (> 0), `kcal`. `date` defaults to the day being viewed (paste) or today (inbox).
`group` falls back to `other` if missing or unknown. `id` is optional: when absent the app derives a stable id
from date, meal, name, grams and kcal, so the same item imported twice stays one entry. Entries imported this
way are marked `estimate: true` unless the item says `"estimate": false`.
