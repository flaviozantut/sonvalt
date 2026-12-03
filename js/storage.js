// User preset storage. Presets with embedded wavetables and samples quickly outgrow the
// ~5 MB localStorage quota, so they live in IndexedDB; localStorage is the fallback when
// IndexedDB is unavailable (private modes, old engines) and the source of a one-time migration.

export const LEGACY_KEY = 'sonvalt.userPresets';
const DB_NAME = 'sonvalt';
const STORE = 'presets';
const MIGRATED_KEY = 'sonvalt.presetsMigrated';

const req = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

/** IndexedDB backend: one record per preset, keyed by name. */
export function idbBackend(idb = globalThis.indexedDB) {
  let dbp = null;
  const open = () => (dbp ||= new Promise((resolve, reject) => {
    const r = idb.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'name' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('database blocked by another tab'));
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      let out;
      Promise.resolve(fn(t.objectStore(STORE))).then((v) => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('transaction aborted'));
    });
  };
  return {
    kind: 'indexeddb',
    list: () => tx('readonly', (s) => req(s.getAll())),
    putMany: (presets) => tx('readwrite', (s) => { for (const p of presets) s.put(p); }),
    remove: (name) => tx('readwrite', (s) => { s.delete(name); }),
  };
}

/** localStorage backend: the whole list as one JSON value. */
export function localBackend(storage = globalThis.localStorage, key = LEGACY_KEY) {
  const read = () => {
    try { const v = JSON.parse(storage.getItem(key)); return Array.isArray(v) ? v : []; } catch { return []; }
  };
  const write = (list) => {
    try { storage.setItem(key, JSON.stringify(list)); } catch (err) {
      throw new Error('browser storage is full — use Export');
    }
  };
  return {
    kind: 'localstorage',
    list: async () => read(),
    putMany: async (presets) => {
      const names = new Set(presets.map((p) => p.name));
      write([...read().filter((p) => !names.has(p.name)), ...presets]);
    },
    remove: async (name) => write(read().filter((p) => p.name !== name)),
  };
}

/**
 * Preset store over a backend. `sanitize` repairs each stored preset (or throws to drop it).
 * When the primary backend is not localStorage, presets found under the legacy key are
 * copied over once; the legacy value is removed only after the copy committed.
 */
export function createPresetStore({ backend, storage = globalThis.localStorage, sanitize = (p) => p }) {
  let ready = null;
  const migrate = async () => {
    if (backend.kind === 'localstorage' || !storage) return;
    const legacy = localBackend(storage, LEGACY_KEY);
    const old = await legacy.list();
    if (old.length) {
      const existing = new Set((await backend.list()).map((p) => p.name));
      await backend.putMany(old.filter((p) => p && typeof p.name === 'string' && !existing.has(p.name)));
    }
    storage.removeItem(LEGACY_KEY);
    storage.setItem(MIGRATED_KEY, '1');
  };
  const init = () => (ready ||= migrate().catch((err) => console.warn('preset migration failed', err)));
  const clean = (list) => list.flatMap((p) => { try { return [sanitize(p)]; } catch { return []; } });

  return {
    get kind() { return backend.kind; },
    async list() {
      await init();
      return clean(await backend.list()).sort((a, b) => a.name.localeCompare(b.name));
    },
    async put(p) { await init(); await backend.putMany([p]); },
    async remove(name) { await init(); await backend.remove(name); },
  };
}

/** Picks IndexedDB when it can be opened, localStorage otherwise. */
export async function openPresetStore({ sanitize } = {}) {
  let backend = localBackend();
  if (globalThis.indexedDB) {
    const idb = idbBackend();
    try { await idb.list(); backend = idb; } catch (err) { console.warn('IndexedDB unavailable, using localStorage', err); }
  }
  return createPresetStore({ backend, sanitize });
}

/** Asks the browser not to evict our data, and reports usage for the settings page. */
export async function storageInfo({ persist = false } = {}) {
  const s = globalThis.navigator?.storage;
  if (!s?.estimate) return null;
  let persisted = s.persisted ? await s.persisted() : false;
  if (persist && !persisted && s.persist) persisted = await s.persist();
  const { usage = 0, quota = 0 } = await s.estimate();
  return { usage, quota, persisted };
}
