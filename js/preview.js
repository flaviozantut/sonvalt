// Preset preview: a short phrase chosen from the preset's tags, played through the engine.

/**
 * Notes to audition a preset with, as { note, at, dur, vel } (times in seconds).
 * Bass plays a low riff, pads a held chord, leads a melody, plucks/keys/arps a
 * broken chord, FX and textures one long note. Untagged presets get a short chord.
 */
export function previewPhrase(tags = []) {
  const has = (t) => tags.includes(t);
  const seq = (notes, step, dur, vel = 0.8) => notes.map((note, i) => ({ note, at: i * step, dur, vel }));
  if (has('Bass')) return seq([36, 36, 48, 36, 43, 36, 46, 48], 0.22, 0.18, 0.85);
  if (has('Pad') || has('Texture') || has('Granular')) return [48, 55, 60, 64].map((note) => ({ note, at: 0, dur: 2.6, vel: 0.7 }));
  if (has('FX')) return [{ note: 60, at: 0, dur: 2.4, vel: 0.8 }];
  if (has('Arp') || has('Seq')) return [{ note: 60, at: 0, dur: 2.4, vel: 0.8 }, { note: 64, at: 0, dur: 2.4, vel: 0.8 }, { note: 67, at: 0, dur: 2.4, vel: 0.8 }];
  if (has('Lead') || has('Mono')) return seq([67, 69, 71, 74, 72, 71, 69, 67], 0.25, 0.22).map((n, i, a) => (i === a.length - 1 ? { ...n, dur: 0.8 } : n));
  if (has('Pluck') || has('Keys')) return seq([60, 64, 67, 72, 67, 64, 60], 0.18, 0.3).concat([60, 64, 67].map((note) => ({ note, at: 1.4, dur: 1, vel: 0.75 })));
  return [48, 60, 64, 67].map((note) => ({ note, at: 0, dur: 1.6, vel: 0.75 }));
}

/** Length of a phrase plus room for the release tail, in seconds. */
export function phraseLength(notes, tail = 0.8) {
  return notes.reduce((m, n) => Math.max(m, n.at + n.dur), 0) + tail;
}

/**
 * Plays `notes` with the given noteOn/noteOff callbacks and timers.
 * Returns stop(): releases every sounding note and cancels the rest. `onEnd` runs
 * once, after the phrase finishes or is stopped.
 */
export function playPhrase(notes, { noteOn, noteOff, onEnd = () => {}, timers = globalThis }) {
  const ids = [];
  const sounding = new Set();
  let done = false;
  const finish = () => { if (done) return; done = true; ids.forEach((id) => timers.clearTimeout(id)); onEnd(); };
  for (const n of notes) {
    ids.push(timers.setTimeout(() => { sounding.add(n.note); noteOn(n.note, n.vel); }, n.at * 1000));
    ids.push(timers.setTimeout(() => { sounding.delete(n.note); noteOff(n.note); }, (n.at + n.dur) * 1000));
  }
  ids.push(timers.setTimeout(finish, phraseLength(notes) * 1000));
  return function stop() {
    if (done) return;
    sounding.forEach((note) => noteOff(note));
    sounding.clear();
    finish();
  };
}
