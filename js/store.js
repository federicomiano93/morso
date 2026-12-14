// Local-first storage. Everything the user does is saved here first, at once; syncing is separate.
// `storage` is anything with getItem/setItem/removeItem (localStorage in the app, a Map in tests).

import { LIBRARY_COLLECTIONS, emptyDay, emptyLibrary, isValidDate, mergeRecords, tombstone, upsert, visible } from './model.js';

export const DEFAULT_REPO = 'federicomiano93/morso-data';

const DAY_PREFIX = 'morso:day:';

const K = {
  day: (date) => `${DAY_PREFIX}${date}`,
  draft: (name) => `morso:draft:${name}`,
  library: 'morso:library',
  meta: 'morso:meta',
  settings: 'morso:settings',
  token: 'morso:token',
};

export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

export function createStore(storage) {
  const listeners = new Set();
  const unsaved = new Map(); // drafts the phone had no room for: kept in memory while the app is open

  function read(key, fallback) {
    try {
      const raw = storage.getItem(key);
      if (raw === null || raw === undefined) return fallback;
      const v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : fallback;
    } catch {
      // Unreadable or blocked storage: behave as if empty rather than crash.
      return fallback;
    }
  }

  function write(key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  const emit = () => listeners.forEach((fn) => fn());

  const metaDefaults = () => ({ dirtyDays: [], libraryDirty: false, shas: {}, lastSync: null, seeded: false });
  const getMeta = () => ({ ...metaDefaults(), ...read(K.meta, {}) });
  const setMeta = (m) => write(K.meta, m);

  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    // ----- diary days -----
    getDay(date) {
      const d = read(K.day(date), null);
      return d && Array.isArray(d.entries) ? d : emptyDay(date);
    },

    /** Save a day. `dirty` (default) queues it for the next sync. Returns false if storage is full. */
    saveDay(day, { dirty = true } = {}) {
      // The "to sync" mark goes first: a mark without a change is harmless, a change without a mark
      // would never be uploaded.
      if (dirty) {
        const m = getMeta();
        if (!m.dirtyDays.includes(day.date)) {
          m.dirtyDays.push(day.date);
          if (!setMeta(m)) return false;
        }
      }
      const ok = write(K.day(day.date), day);
      if (ok) emit();
      return ok;
    },

    /** Add or replace entries (by id) in one day. */
    putEntries(date, entries) {
      let day = this.getDay(date);
      for (const e of entries) day = { ...day, entries: upsert(day.entries, e) };
      return this.saveDay(day);
    },

    /** Replace `original` with `entry`, perhaps on another day. All or nothing: it never ends up on both days. */
    moveEntry(original, entry) {
      const before = this.getDay(entry.date);
      if (!this.putEntries(entry.date, [entry])) return false;
      if (entry.date === original.date) return true;
      // The old day keeps a tombstone so that the move syncs.
      if (this.putEntries(original.date, [tombstone(original)])) return true;
      this.saveDay(before);
      return false;
    },

    /** Characters held in the browser's storage, to warn before it is full. */
    usedChars() {
      let n = 0;
      try {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          n += key.length + (storage.getItem(key) || '').length;
        }
      } catch { /* storage blocked: nothing to measure */ }
      return n;
    },

    /** Every date with a saved day, oldest first. */
    listDates() {
      const dates = [];
      try {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (!key || !key.startsWith(DAY_PREFIX)) continue;
          const date = key.slice(DAY_PREFIX.length);
          if (isValidDate(date)) dates.push(date);
        }
      } catch {
        return [];
      }
      return dates.sort();
    },

    /** Entries of one type over all days (or from `from` to `to`, inclusive), oldest day first. */
    listEntries(type, { from = '', to = '9999-12-31' } = {}) {
      return this.listDates()
        .filter((d) => d >= from && d <= to)
        .flatMap((d) => visible(this.getDay(d).entries).filter((e) => (e.type || 'food') === type));
    },

    // ----- drafts: work in progress that must survive the app being closed -----
    // A draft (the workout being done, a running fast) lives only on this phone and is never synced;
    // it becomes a diary entry when the user finishes it.
    getDraft: (name) => unsaved.get(name) || read(K.draft(name), null),
    /** `keep`: when there is no room, hold the draft in memory, so it lasts at least while the app is open. */
    saveDraft(name, value, { keep = false } = {}) {
      const ok = write(K.draft(name), value);
      if (ok) unsaved.delete(name);
      else if (keep) unsaved.set(name, value);
      return ok;
    },
    clearDraft(name) {
      unsaved.delete(name);
      try {
        storage.removeItem(K.draft(name));
        return true;
      } catch {
        return false;
      }
    },

    // ----- library (foods, saved meals, exercises, routines, recipes) -----
    getLibrary() {
      const l = read(K.library, null);
      return l && Array.isArray(l.foods) ? { ...emptyLibrary(), ...l } : emptyLibrary();
    },

    saveLibrary(lib, { dirty = true } = {}) {
      if (dirty) {
        const m = getMeta();
        m.libraryDirty = true;
        if (!setMeta(m)) return false;
      }
      const ok = write(K.library, lib);
      if (ok) emit();
      return ok;
    },

    /** Add or replace one record in a library collection (see LIBRARY_COLLECTIONS). */
    putRecord(collection, record) {
      if (!LIBRARY_COLLECTIONS.includes(collection)) throw new Error(`Unknown collection: ${collection}`);
      const lib = this.getLibrary();
      return this.saveLibrary({ ...lib, [collection]: upsert(lib[collection], record) });
    },
    putFood(food) {
      return this.putRecord('foods', food);
    },
    putMeal(meal) {
      return this.putRecord('meals', meal);
    },

    /** Add starter foods once, without touching anything the user already has. */
    seedFoods(foods) {
      const m = getMeta();
      if (m.seeded) return;
      const lib = this.getLibrary();
      this.saveLibrary({ ...lib, foods: mergeRecords(foods, lib.foods) });
      const m2 = getMeta();
      m2.seeded = true;
      setMeta(m2);
    },

    // ----- sync bookkeeping -----
    getMeta,
    setMeta,
    dirtyDays: () => getMeta().dirtyDays.slice(),
    libraryDirty: () => getMeta().libraryDirty,
    clearDirtyDay(date) {
      const m = getMeta();
      m.dirtyDays = m.dirtyDays.filter((d) => d !== date);
      setMeta(m);
    },
    clearLibraryDirty() {
      const m = getMeta();
      m.libraryDirty = false;
      setMeta(m);
    },
    getSha: (path) => getMeta().shas[path] || null,
    setSha(path, sha) {
      const m = getMeta();
      m.shas[path] = sha;
      setMeta(m);
    },
    markSynced(iso) {
      const m = getMeta();
      m.lastSync = iso;
      setMeta(m);
    },

    // ----- settings and token -----
    getSettings: () => ({ repo: DEFAULT_REPO, showCalories: false, ...read(K.settings, {}) }),
    saveSettings(patch) {
      write(K.settings, { ...this.getSettings(), ...patch });
      emit();
    },
    // The token lives only here, on this device. It is never logged or sent anywhere but GitHub.
    getToken() {
      try {
        return storage.getItem(K.token) || '';
      } catch {
        return '';
      }
    },
    setToken(token) {
      try {
        if (token) storage.setItem(K.token, token);
        else storage.removeItem(K.token);
      } catch {
        return false;
      }
      emit();
      return true;
    },
  };
}
