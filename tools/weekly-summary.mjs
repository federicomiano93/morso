// Writes data/summaries/*.md from the diary, so Claude can judge the weeks without rereading every day.
//   npm run summary                 reads ../data
//   npm run summary -- <folder>     reads another copy of morso-data
// Every week with data is regenerated, so late corrections are picked up. Nothing else is touched.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dateStr, isValidDate } from '../js/model.js';
import { renderAll } from './summary-lib.mjs';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

export function run(dataDir, today = dateStr()) {
  const diary = join(dataDir, 'diary');
  if (!existsSync(diary)) return { weeks: 0, written: 0, unreadable: [], message: `No diary in ${dataDir} yet: nothing to summarise.` };
  const days = new Map();
  const unreadable = [];
  for (const name of readdirSync(diary)) {
    const date = name.replace(/\.json$/, '');
    if (!name.endsWith('.json') || !isValidDate(date)) continue;
    try {
      const day = JSON.parse(readFileSync(join(diary, name), 'utf8'));
      if (!Array.isArray(day.entries)) throw new Error('no entries');
      days.set(date, day);
    } catch {
      unreadable.push(name); // one bad file must not hide the rest of the diary
    }
  }
  const files = renderAll(days, today);
  const out = join(dataDir, 'summaries');
  let written = 0;
  if (files.size) mkdirSync(out, { recursive: true });
  for (const [name, text] of files) {
    const path = join(out, name);
    if (existsSync(path) && readFileSync(path, 'utf8').replace(/\r/g, '') === text) continue;
    writeFileSync(path, text);
    written += 1;
  }
  const weeks = Math.max(0, files.size - 1);
  return { weeks, written, unreadable, message: weeks ? `${weeks} week(s) summarised, ${written} file(s) updated in ${out}.` : 'The diary is empty: nothing to summarise.' };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run(resolve(process.argv[2] || join(appRoot, '..', 'data')));
  console.log(r.message);
  if (r.unreadable.length) {
    console.error(`Skipped, not readable: ${r.unreadable.join(', ')}`);
    process.exitCode = 1;
  }
}
