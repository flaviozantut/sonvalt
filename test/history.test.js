import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from '../js/history.js';

function setup(opts = {}) {
  let state = { a: 0, b: [] };
  const timers = [];
  const h = createHistory({
    capture: () => structuredClone(state),
    apply: (s) => { state = structuredClone(s); },
    setTimer: (fn) => { timers.push(fn); return timers.length; },
    clearTimer: (id) => { timers[id - 1] = null; },
    ...opts,
  });
  return { h, get: () => state, set: (s) => { state = s; }, flush: () => timers.splice(0).forEach((f) => f && f()) };
}

test('begin/end records one entry; undo and redo restore', () => {
  const t = setup();
  t.h.begin('A'); t.set({ a: 1, b: [] }); t.set({ a: 2, b: [] }); t.h.end();
  t.h.begin('B'); t.set({ a: 2, b: [1] }); t.h.end();
  assert.equal(t.h.undo(), 'B');
  assert.deepEqual(t.get(), { a: 2, b: [] });
  assert.equal(t.h.undo(), 'A');
  assert.deepEqual(t.get(), { a: 0, b: [] });
  assert.equal(t.h.undo(), null);
  assert.equal(t.h.redo(), 'A');
  assert.equal(t.h.redo(), 'B');
  assert.deepEqual(t.get(), { a: 2, b: [1] });
  assert.equal(t.h.redo(), null);
});

test('changes that end where they started leave no entry', () => {
  const t = setup();
  t.h.begin('noop'); t.set({ a: 1, b: [] }); t.set({ a: 0, b: [] }); t.h.end();
  assert.equal(t.h.canUndo, false);
});

test('touch coalesces a burst until it pauses', () => {
  const t = setup();
  for (let i = 1; i <= 5; i++) { t.h.touch('wheel'); t.set({ a: i, b: [] }); }
  t.flush();
  t.h.touch('wheel'); t.set({ a: 9, b: [] }); t.flush();
  t.h.undo();
  assert.equal(t.get().a, 5);
  t.h.undo();
  assert.equal(t.get().a, 0);
});

test('a different label closes the open burst', () => {
  const t = setup();
  t.h.touch('x'); t.set({ a: 1, b: [] });
  t.h.begin('y'); t.set({ a: 2, b: [] }); t.h.end();
  assert.equal(t.h.undo(), 'y');
  assert.equal(t.h.undo(), 'x');
  assert.equal(t.get().a, 0);
});

test('undo during an open burst commits it first', () => {
  const t = setup();
  t.h.touch('x'); t.set({ a: 3, b: [] });
  assert.equal(t.h.undoLabel, 'x');
  assert.equal(t.h.undo(), 'x');
  assert.equal(t.get().a, 0);
  assert.equal(t.h.redo(), 'x');
  assert.equal(t.get().a, 3);
});

test('a new change clears redo; the stack is bounded', () => {
  const t = setup({ limit: 3 });
  for (let i = 1; i <= 5; i++) { t.h.begin('s' + i); t.set({ a: i, b: [] }); t.h.end(); }
  t.h.undo();
  t.h.begin('new'); t.set({ a: 42, b: [] }); t.h.end();
  assert.equal(t.h.canRedo, false);
  const labels = [];
  let l; while ((l = t.h.undo())) labels.push(l);
  assert.deepEqual(labels, ['new', 's4', 's3']);
});

test('changes made while applying a snapshot are not recorded', () => {
  let h;
  let state = { a: 0 };
  h = createHistory({
    capture: () => ({ ...state }),
    apply: (s) => { h.begin('echo'); state = { ...s }; h.end(); },
  });
  h.begin('A'); state = { a: 1 }; h.end();
  h.undo();
  assert.equal(h.canRedo, true);
  assert.equal(h.redoLabel, 'A');
  assert.equal(h.canUndo, false);
});

test('typed arrays are compared by identity', () => {
  const buf = new Float32Array(4);
  let state = { smp: buf };
  const h = createHistory({ capture: () => ({ ...state }), apply: (s) => { state = { ...s }; } });
  h.begin('same'); h.end();
  assert.equal(h.canUndo, false);
  h.begin('swap'); state = { smp: new Float32Array(4) }; h.end();
  assert.equal(h.canUndo, true);
  h.undo();
  assert.equal(state.smp, buf);
});

test('relabel names the open change', () => {
  const t = setup();
  t.h.relabel('ignored');
  t.h.begin('Edit'); t.h.relabel('Osc A Detune'); t.set({ a: 1, b: [] }); t.h.end();
  assert.equal(t.h.undoLabel, 'Osc A Detune');
});
