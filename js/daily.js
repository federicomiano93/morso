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

// ---------- local time <-> <input type="datetime-local"> ----------
// That input holds "YYYY-MM-DDTHH:mm" in local time with no zone. Stored times are UTC ISO strings,
// so both directions go through the local calendar, which keeps midnight and clock changes right.

const p2 = (n) => String(n).padStart(2, '0');

/** UTC ISO string -> the text a datetime-local input shows (local time, to the minute). */
export function toLocalInput(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/**
 * datetime-local text -> UTC ISO string, or null when it is empty or not a real time. A time that does
 * not exist because the clocks jumped forward (e.g. 01:30 on the last Sunday of March) is refused rather
 * than silently moved to another hour.
 */
export function fromLocalInput(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(text || '').trim());
  if (!m) return null;
  const [y, mo, d, hh, mi] = m.slice(1).map(Number);
  const date = new Date(y, mo - 1, d, hh, mi, 0, 0);
  if (Number.isNaN(date.getTime())) return null;
  return toLocalInput(date.toISOString()) === text.trim() ? date.toISOString() : null;
}

/** "14:05"; "tomorrow 04:30"; "yesterday 22:00"; otherwise "Wed 08:30". Local time. */
export function clockLabel(iso, now = new Date()) {
  const d = new Date(iso);
  const time = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
  const day = dateStr(d);
  const today = dateStr(now);
  const dayNum = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000;
  const diff = dayNum(day) - dayNum(today);
  if (diff === 0) return time;
  if (diff === 1) return `tomorrow ${time}`;
  if (diff === -1) return `yesterday ${time}`;
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}

/** "16 h at 12:30" (or "16 h, reached at 12:30"): the target and when it is or was reached. Empty without a target. */
export function fastTargetText(fast, now = new Date()) {
  const progress = fastProgress(fast, now.getTime());
  if (!progress.endsAt) return '';
  return `${toNum(fast.targetH)} h${progress.reached ? ', reached' : ''} at ${clockLabel(progress.endsAt.toISOString(), now)}`;
}
