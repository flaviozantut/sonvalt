import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewPhrase, phraseLength, playPhrase } from '../js/preview.js';

function fakeTimers() {
  let now = 0, id = 0;
  const q = new Map();
  return {
    setTimeout: (fn, ms) => { q.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout: (i) => q.delete(i),
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...q.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        q.delete(next[0]); now = next[1].at; next[1].fn();
      }
      now = end;
    },
  };
}

test('phrases are valid for every tag and for no tags', () => {
  for (const tags of [[], ['Bass'], ['Pad'], ['Lead'], ['Pluck'], ['Keys'], ['FX'], ['Arp'], ['Seq'], ['Texture'], ['Mono'], ['Granular']]) {
    const notes = previewPhrase(tags);
    assert.ok(notes.length > 0, tags.join());
    for (const n of notes) {
      assert.ok(n.note >= 0 && n.note <= 127 && n.at >= 0 && n.dur > 0 && n.vel > 0 && n.vel <= 1);
    }
    assert.ok(phraseLength(notes) <= 4, 'previews stay short');
  }
  assert.ok(Math.max(...previewPhrase(['Bass']).map((n) => n.note)) <= 48, 'bass stays low');
});

test('playPhrase releases every note and ends once', () => {
  const t = fakeTimers();
  const on = new Set(), log = [];
  let ends = 0;
  playPhrase(previewPhrase(['Lead']), { noteOn: (n) => { on.add(n); log.push(n); }, noteOff: (n) => on.delete(n), onEnd: () => ends++, timers: t });
  t.advance(10000);
  assert.equal(on.size, 0);
  assert.equal(log.length, 8);
  assert.equal(ends, 1);
});

test('stop releases sounding notes and cancels the rest', () => {
  const t = fakeTimers();
  const on = new Set();
  let ends = 0, count = 0;
  const stop = playPhrase(previewPhrase(['Pad']), { noteOn: (n) => { on.add(n); count++; }, noteOff: (n) => on.delete(n), onEnd: () => ends++, timers: t });
  t.advance(500);
  assert.equal(on.size, 4);
  stop(); stop();
  assert.equal(on.size, 0);
  t.advance(10000);
  assert.equal(count, 4);
  assert.equal(ends, 1);
});
