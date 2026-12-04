// Per-device app settings (not part of presets: loading a preset must not change them).
const KEY = 'sonvalt.settings';
const DEFAULTS = {
  clockSource: 'internal',    // 'internal' | 'midi'
  programChange: false,       // MIDI Program Change selects presets
  randomGroups: ['osc', 'filter', 'env', 'lfo', 'fx'],
  randomAmount: 0.25,
};

let cache = null;
export function getSettings() {
  if (!cache) {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* corrupted: use defaults */ }
    cache = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (k in stored && typeof stored[k] === typeof DEFAULTS[k]) cache[k] = stored[k];
  }
  return cache;
}
export function setSetting(k, v) {
  getSettings()[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* storage full or blocked */ }
}
