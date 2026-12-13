// Wording for records (pure, unit-tested): used by the finish-workout toast, the workout detail page
// and the exercise progress page.

import { formatTime, numText } from './workout.js';

export const RECORD_LABELS = {
  kg: 'Heaviest weight',
  e1rm: 'Best estimated one-rep max',
  reps: 'Most reps',
  seconds: 'Longest time',
};

/** "100 kg", "est. 120 kg", "12 reps", "1:30", "+10 kg" (added weight on a bodyweight exercise). */
export function recordValue(type, value, kind) {
  if (type === 'seconds') return formatTime(value);
  if (type === 'reps') return `${value} ${value === 1 ? 'rep' : 'reps'}`;
  if (type === 'e1rm') return `est. ${numText(value)} kg`;
  return `${kind === 'bodyweight' ? '+' : ''}${numText(value)} kg`;
}

/**
 * Records for the toast. For one exercise the real weight is preferred over the estimated max.
 * Up to two are named, then "+N more".
 */
export function newRecordSummary(records, entry) {
  const kindOf = (id) => ((entry.exercises || []).find((x) => x.exerciseId === id) || {}).kind;
  const hasReal = new Set(records.filter((r) => r.type === 'kg').map((r) => r.exerciseId));
  const kept = records.filter((r) => !(r.type === 'e1rm' && hasReal.has(r.exerciseId)));
  if (!kept.length) return '';
  const names = kept.slice(0, 2).map((r) => `${r.name} ${recordValue(r.type, r.value, kindOf(r.exerciseId))}`);
  const more = kept.length > 2 ? ` +${kept.length - 2} more` : '';
  return `${kept.length === 1 ? 'New record' : 'New records'}: ${names.join(', ')}${more}`;
}
