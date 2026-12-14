# Morso

Personal iPhone app (installable PWA) for one user: food diary and gym workout log, with Claude
as the analysis partner. Plain HTML/JS, no build step, works offline. This repository holds **code only**;
the diary lives in the private repository `morso-data` (see [docs/data-format.md](docs/data-format.md)).

## Run locally

```bash
python -m http.server 5917 --bind 127.0.0.1
```

Open <http://127.0.0.1:5917/>. The service worker serves files from a cache named after their content hash: after changing any app
file run `npm run stamp` (a test fails if you forget), then reload twice (or use a private window).

## Tests

```bash
npm test
```

Uses Node's built-in test runner (Node 22+, no dependencies). CI runs it on every push. The tests cover the
data model, merging, import parsing, the GitHub client (against a mock), Open Food Facts conversion and the
sync engine (against an in-memory fake of the GitHub API). They do not cover the screens or iOS behaviour.

## Workouts

The Workouts tab holds routines, the workout being done and the history. A workout in progress is a
draft saved on the phone after every change (never synced); finishing it writes a diary entry of type
`workout`. The rest timer works from timestamps, so it stays right when iOS suspends the page; the beep
needs the app open and the screen on (the Wake Lock API keeps it on where Safari supports it). Exercises
come from a built-in catalogue (`js/exercise-catalogue.js`, loaded only when you pick one) plus your own.
Files: `js/workout.js` (pure logic), `js/workout-card.js` (exercise card), `js/screens-*.js` (screens),
`js/shell.js` (navigation shared by all screens). Data shapes are in [docs/data-format.md](docs/data-format.md).

## Barcodes

"Scan barcode" reads the camera live (nothing is saved) with the vendored ZXing library (`vendor/zxing/`), looks in your own
foods first and then in Open Food Facts. The number can also be typed. The camera needs HTTPS or localhost.

## Weekly summary

`npm run summary` reads `../data` (a clone of `morso-data`) and writes `summaries/` there: one Markdown file per week
and an index, so Claude can judge the weeks without rereading every day. How Claude should use them is in
[docs/analysis-guide.md](docs/analysis-guide.md).

## Progress

The Progress tab shows body weight (daily weigh-ins with a 7-day average), fruit and vegetables and
protein for the last 14 days, workouts per week, and per-exercise records and charts. Days with no food
logged are shown as empty slots, never as zero. Charts are small hand-made SVG (`js/charts.js`, no
library); each has a text summary and a "Show as table". The numbers come from `js/progress.js`.
A finished workout names any new record in its toast; estimated one-rep maxes (Epley, up to 12 reps)
are always labelled as estimates.

## Recipes, water and fasting

- **Recipes** (My foods, meals & recipes): ingredients with grams for the whole dish and a number of servings.
  Eating a recipe logs one diary entry per ingredient, scaled to the portion, so fruit, vegetables and protein
  stay countable. Logic in `js/recipes.js`, screens in `js/screens-recipes.js`. The food picker for ingredients is
  the normal Add screen with a `pick` parameter.
- **Water**: a counter card on the Diary (one record per day, saved at once).
- **Fasting**: start and end on the Diary card; the running fast is a draft on the phone and becomes a diary entry
  when ended. The app cannot send an alert when the target is reached. Times are kept as UTC and shown in local
  time; `datetime-local` conversion (including skipped hours when the clocks change) is in `js/daily.js`.

## Sync and the token

The app saves to the phone first and syncs to `morso-data` in the background through the GitHub REST API.
A fine-grained token limited to `morso-data` (Contents: read and write) is pasted once in Settings and is
stored only on the device; it is never in this repository. If you add a new JS file, also list it in
`sw.js` (a test checks this) so that it works offline.

## Icons

`npm run icons` regenerates the PNG icons from `tools/make-icons.mjs`.
