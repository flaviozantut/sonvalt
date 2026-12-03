import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPresetStore, localBackend, LEGACY_KEY } from '../js/storage.js';

class FakeStorage {
  constructor(init = {}) { this.m = new Map(Object.entries(init)); this.quota = Infinity; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { if (String(v).length > this.quota) throw new Error('QuotaExceededError'); this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

// Same contract as idbBackend, backed by a Map.
const memBackend = () => {
  const m = new Map();
  return {
    kind: 'memory',
    list: async () => [...m.values()].map((p) => structuredClone(p)),
    putMany: async (ps) => { for (const p of ps) m.set(p.name, structuredClone(p)); },
    remove: async (n) => { m.delete(n); },
  };
};

test('put, list sorted by name, replace and remove', async () => {
  const store = createPresetStore({ backend: memBackend(), storage: new FakeStorage() });
  await store.put({ name: 'b', params: {} });
  await store.put({ name: 'a', params: {} });
  await store.put({ name: 'b', params: { x: 1 } });
  assert.deepEqual((await store.list()).map((p) => p.name), ['a', 'b']);
  assert.deepEqual((await store.list())[1].params, { x: 1 });
  await store.remove('a');
  assert.deepEqual((await store.list()).map((p) => p.name), ['b']);
});

test('migrates legacy localStorage presets once, without overwriting', async () => {
  const storage = new FakeStorage({ [LEGACY_KEY]: JSON.stringify([{ name: 'old', params: {} }, { name: 'kept', params: { v: 'legacy' } }, 'junk']) });
  const backend = memBackend();
  await backend.putMany([{ name: 'kept', params: { v: 'new' } }]);
  const store = createPresetStore({ backend, storage });
  const list = await store.list();
  assert.deepEqual(list.map((p) => p.name), ['kept', 'old']);
  assert.deepEqual(list[0].params, { v: 'new' });
  assert.equal(storage.getItem(LEGACY_KEY), null, 'legacy key removed after copying');
});

test('keeps the legacy key when the copy fails', async () => {
  const storage = new FakeStorage({ [LEGACY_KEY]: JSON.stringify([{ name: 'old', params: {} }]) });
  const backend = memBackend();
  backend.putMany = async () => { throw new Error('disk full'); };
  const store = createPresetStore({ backend, storage });
  const warn = console.warn; console.warn = () => {};
  try { await store.list(); } finally { console.warn = warn; }
  assert.notEqual(storage.getItem(LEGACY_KEY), null);
});

test('sanitize repairs or drops stored presets', async () => {
  const backend = memBackend();
  await backend.putMany([{ name: 'ok', params: {} }, { name: 'bad' }]);
  const store = createPresetStore({
    backend, storage: new FakeStorage(),
    sanitize: (p) => { if (!p.params) throw new Error('nope'); return { ...p, clean: true }; },
  });
  assert.deepEqual(await store.list(), [{ name: 'ok', params: {}, clean: true }]);
});

test('localStorage backend reports a full quota as an error', async () => {
  const storage = new FakeStorage();
  storage.quota = 50;
  const store = createPresetStore({ backend: localBackend(storage), storage });
  await store.put({ name: 'small', params: {} });
  await assert.rejects(store.put({ name: 'big', params: { blob: 'x'.repeat(100) } }), /storage is full/);
  assert.deepEqual((await store.list()).map((p) => p.name), ['small']);
});
