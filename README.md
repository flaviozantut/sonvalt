# Sonvalt

A polyphonic wavetable synthesizer that runs entirely in the browser. No plugins and no build step: plain ES modules, the Web Audio API (AudioWorklet), and a small WebAssembly SIMD kernel for the oscillators.

**▶ Play it now: [flaviozantut.github.io/sonvalt](https://flaviozantut.github.io/sonvalt/)**. Click **Power on**, then play with your computer keyboard. To use a MIDI controller, click **Connect MIDI** in the GLOBAL tab.

![Sonvalt playing the "Spectral Drift" preset](docs/screenshot.png)

On a phone, the panels stack and the keyboard fits the screen width:

<img src="docs/mobile.png" alt="Sonvalt on a phone, showing the Supersaw Lead preset" width="300">

## Features

**Oscillators**
- Two wavetable oscillators (A, B) with 13 built-in tables, frame position, up to 16-voice unison (detune, blend, stereo spread) and warp modes: Sync, Bend+/−, Squeeze, Mirror, Quantize and FM (A↔B).
- Osc C with four modes: Wavetable, Sample (loop, root note), Granular (size, density, spray, pitch randomization, scan) and Spectral (resynthesizes the sample into a pitch-tracking wavetable).
- Sub oscillator and noise.
- Wavetable editor: freehand drawing, 64-harmonic editor, formula input (`x`, `w`, `f`, `Math` helpers), morphing between frames (linear and spectral), WAV import.

**Filters and modulation**
- Two filters, serial or parallel: LP12/24, HP12/24, BP, Notch, Ladder, Comb+/−, Formant (vowel) and Phaser.
- 3 envelopes with adjustable curves, 4 LFOs with drawable shapes, tempo sync, delay, rise and phase.
- Drag-and-drop modulation matrix covering voice and effect parameters; 4 macros, velocity, mod wheel, aftertouch, pitch bend and MPE slide.

**Performance**
- Arpeggiator (7 patterns, octaves, gate, swing, latch) and a 32-step sequencer with piano roll and per-step velocity, gate length, chance, ratchets (up to 4 hits per step) and 303-style slides.
- MIDI input: sustain pedal, channel and polyphonic aftertouch, CC74, MIDI Learn on any knob, full MPE support.
- MIDI Clock sync (tempo plus Start/Stop/Continue for the arp and sequencer) and Program Change to switch presets, both on the GLOBAL page.
- Microtuning: load Scala `.scl` scales and `.kbm` keyboard mappings; the tuning is saved with the preset.
- Computer keyboard: `A`–`;` white keys, `W E T Y U O P` black keys, `Z`/`X` octave.

**Effects**
- Reorderable rack (drag the panel titles): Distortion, Filter, Chorus, Phaser, Dimension, Delay (synced, ping-pong), Reverb, EQ, Multiband and Compressor, plus a safety limiter on the output.

**Presets and app**
- 295 tagged factory presets and a browser with search, tag filters and a ▶ button to preview each preset.
- User presets are saved in the browser (IndexedDB). Edited wavetables and samples are embedded in the preset, and presets can be exported and imported as `.sonvalt.json`.
- **Share** copies a link with the sound encoded in the URL fragment (nothing is uploaded). Custom wavetables and samples are left out of links; use Export for those.
- Undo/redo for every edit (`⌘Z` / `⇧⌘Z`, or `Ctrl+Z` / `Ctrl+Y`).
- 🎲 **Mutate** nudges the current sound and **Randomize** rolls a new one, per group (oscillators, filters, envelopes, LFOs, effects).
- **● REC** records the output to a 24- or 16-bit WAV file, or sends the recording to Osc C as a sample (resampling).
- Works on tablets and phones (touch: long-press a knob for its menu; tap a ⠿ source, then a knob, to add modulation).
- Keyboard and screen-reader friendly: knobs are sliders (arrows, Page Up/Down, Home/End, Delete resets, Enter opens the menu).
- Installable as a PWA and works offline once loaded. Chrome and Edge show an **Install app** button on the GLOBAL page; in Safari, use File → Add to Dock.

## Running

Browsers only allow AudioWorklet and ES modules over HTTP, so serve the folder instead of opening `index.html` directly:

```bash
python3 serve.py 5173
```

Then open <http://localhost:5173> and click **Power on**. `serve.py` disables caching so code changes are picked up on reload. Any static file server works too.

Recommended browsers: recent Chrome, Edge or Firefox. Safari plays audio but has no Web MIDI.

## WebAssembly kernel

The unison wavetable oscillator runs in a WebAssembly SIMD kernel (`dsp/dsp.zig`, compiled to `js/sonvalt-dsp.wasm`). In a heavy benchmark it is about 1.7× faster than the JavaScript path. If the kernel is unavailable, the engine falls back to JavaScript automatically, and you can switch between the two on the GLOBAL page.

To rebuild it (requires [Zig](https://ziglang.org) 0.14 or newer; CI uses 0.16.0, which reproduces the committed file byte for byte):

```bash
sh dsp/build.sh
```

## Tests

The tests use Node's built-in runner (Node 22 or newer) and need no dependencies. They cover the preset schema and sanitizer, storage, undo history, share links, WAV encoding, MIDI clock, randomization, Scala tuning, wavetable serialization, the service-worker file list, PWA install hints, and the audio engine itself (rendered offline, including JavaScript vs WebAssembly parity and sequencer timing).

```bash
npm test
```

CI (`.github/workflows/ci.yml`) runs the tests and checks that `js/sonvalt-dsp.wasm` matches its Zig source.

## Project structure

```
index.html              App shell
css/style.css           Styles
js/main.js              UI, state, presets, MIDI and audio graph
js/synth-processor.js   AudioWorklet engine (voices, oscillators, filters, envelopes, LFOs, arp/seq)
js/recorder-processor.js  AudioWorklet that captures the output for REC
js/wavetables.js        Wavetable generation, mipmapping, serialization, spectral resynthesis
js/params.js            Parameter definitions and modulation sources/destinations
js/fx.js                Effects rack
js/presets.js           Factory presets
js/ui.js                Knob component, menus, dialog focus handling
js/wtedit.js            Wavetable editor
js/seq.js               Step sequencer editor and step lanes
js/browser.js           Preset browser
js/preset-schema.js     Preset validation and repair (imports, links, storage)
js/storage.js           User presets in IndexedDB (localStorage fallback and migration)
js/history.js           Undo/redo
js/share.js             Preset links
js/wav.js               WAV encoding and recording helpers
js/midiclock.js         MIDI clock tempo follower
js/settings.js          Per-device settings
js/random.js            Mutate / Randomize
js/tuning.js            Scala .scl/.kbm parsing and frequency tables
js/pwa.js               PWA install button and hints
test/                   Node tests (npm test)
dsp/                    WebAssembly kernel source (Zig)
sw.js, manifest.webmanifest, icons/   PWA files
serve.py                Development server
```

## License

[MIT](LICENSE)
