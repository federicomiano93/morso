// Water and fasting: pure logic. One water record per day; a fast is saved on the local day it ended.

import { dateStr, newId, nowIso, toNum, visible } from './model.js';

// ---------- water ----------

export const GLASS_ML = 250;
const MAX_ML = 15000; // keeps a stuck button from writing nonsense

export function waterMl(entries) {
  const e = visible(entries).find((x) => x.type === 'water');
  return e ? Math.min(MAX_ML, Math.round(toNum(e.ml) || 0)) : 0;
}

/** The day's water record after adding `delta` ml (negative to take back), never below 0. */
export function addWater(entries, date, delta, now = nowIso()) {
  const id = `water-${date}`;
  const old = (entries || []).find((x) => x.id === id); // also a deleted one: same id, so it is revived
  const ml = Math.min(MAX_ML, Math.max(0, waterMl(entries) + delta));
  return { id, type: 'water', date, ml, createdAt: (old && old.createdAt) || now, updatedAt: now };
}

// ---------- fasting ----------

export const FAST_TARGETS = [12, 14, 16, 18, 20, 24];
const MAX_FAST_H = 24 * 7;

/** Elapsed time from timestamps, so it is right even after the phone slept for hours. */
export function fastProgress(fast, now = Date.now()) {
  const ms = Math.max(0, now - Date.parse(fast.startedAt)) || 0;
  const targetMs = (toNum(fast.targetH) || 0) * 3600000;
  return {
    ms,
    percent: targetMs ? Math.min(100, Math.floor((ms / targetMs) * 100)) : null,
    reached: targetMs > 0 && ms >= targetMs,
    endsAt: targetMs ? new Date(Date.parse(fast.startedAt) + targetMs) : null,
  };
}

export function formatElapsed(ms) {
  const minutes = Math.floor(Math.max(0, ms || 0) / 60000);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Returns a message, or '' when the times make sense. */
export function validateFast(startedAt, endedAt, now = Date.now()) {
  const a = Date.parse(startedAt);
  const b = Date.parse(endedAt);
  if (!Number.isFinite(a)) return 'Enter when the fast started.';
  if (!Number.isFinite(b)) return 'Enter when the fast ended.';
  if (a > now || b > now) return 'The time cannot be in the future.';
  if (b <= a) return 'The end must be after the start.';
  if (b - a > MAX_FAST_H * 3600000) return 'That is longer than a week: check the dates.';
  return '';
}

/** The diary entry for a finished fast. */
export function finishFast(fast, endedAt = nowIso(), now = nowIso()) {
  return {
    id: fast.id || newId(),
    type: 'fast',
    date: dateStr(new Date(endedAt)),
    startedAt: new Date(fast.startedAt).toISOString(),
    endedAt: new Date(endedAt).toISOString(),
    targetH: toNum(fast.targetH) || null,
    createdAt: fast.createdAt || now,
    updatedAt: now,
  };
}
