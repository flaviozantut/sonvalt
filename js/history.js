// Global undo/redo over whole-state snapshots. Snapshots are small (params, matrix, LFO shapes,
// sequencer, FX order, table names; big buffers are kept by reference), so full copies are simpler
// and more robust than inverse operations.
//
// Usage: call begin(label) before a change and end() after it (a knob drag, a menu action), or
// touch(label) for bursts such as wheel turns and typing, which coalesce until the burst pauses.

export function createHistory({ capture, apply, equal = sameJSON, limit = 100, debounce = 400, onChange = () => {}, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  const undoStack = [];
  const redoStack = [];
  let pending = null;          // { label, before } while a change is in progress
  let timer = null;
  let applying = false;

  const commit = () => {
    if (timer) { clearTimer(timer); timer = null; }
    if (!pending) return false;
    const { label, before } = pending;
    pending = null;
    if (equal(before, capture())) return false;
    undoStack.push({ label, state: before });
    if (undoStack.length > limit) undoStack.shift();
    redoStack.length = 0;
    onChange();
    return true;
  };

  const api = {
    /** Starts a change; nested or repeated begins keep the first snapshot. */
    begin(label) {
      if (applying) return;
      if (pending && pending.label !== label) commit();
      if (!pending) pending = { label, before: capture() };
    },
    /** Finishes the change started with begin(); no entry if nothing changed. */
    end() { if (!applying) commit(); },
    /** begin() + end() after `debounce` ms of quiet, for continuous input. */
    touch(label) {
      if (applying) return;
      api.begin(label);
      if (timer) clearTimer(timer);
      timer = setTimer(commit, debounce);
    },
    /** Names the change in progress after the fact (the first handler knows what it edited). */
    relabel(label) { if (pending && !applying) pending.label = label; },
    /** Records an already-made change whose prior state the caller captured. */
    record(label, before) {
      if (applying) return;
      commit();
      pending = { label, before };
      commit();
    },
    undo() {
      commit();
      const e = undoStack.pop();
      if (!e) return null;
      redoStack.push({ label: e.label, state: capture() });
      run(e.state);
      return e.label;
    },
    redo() {
      commit();
      const e = redoStack.pop();
      if (!e) return null;
      undoStack.push({ label: e.label, state: capture() });
      run(e.state);
      return e.label;
    },
    get canUndo() { return undoStack.length > 0 || !!pending; },
    get canRedo() { return redoStack.length > 0; },
    get undoLabel() { return pending?.label ?? undoStack.at(-1)?.label ?? null; },
    get redoLabel() { return redoStack.at(-1)?.label ?? null; },
    get applying() { return applying; },
    clear() { undoStack.length = 0; redoStack.length = 0; pending = null; onChange(); },
  };

  function run(state) {
    applying = true;
    try { apply(state); } finally { applying = false; }
    onChange();
  }
  return api;
}

function sameJSON(a, b) {
  return JSON.stringify(a, skipBuffers) === JSON.stringify(b, skipBuffers);
}
// Typed arrays are compared by identity: snapshots share them by reference.
const ids = new WeakMap();
let nextId = 1;
function skipBuffers(_k, v) {
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) {
    if (!ids.has(v)) ids.set(v, nextId++);
    return `#buf${ids.get(v)}`;
  }
  return v;
}
