# Sonvalt

A polyphonic wavetable synthesizer that runs entirely in the browser. No plugins and no build step: plain ES modules, the Web Audio API (AudioWorklet), and a small WebAssembly SIMD kernel for the oscillators.

**▶ Play it now: [flaviozantut.github.io/sonvalt](https://flaviozantut.github.io/sonvalt/)**. Click **Power on**, then play with your computer keyboard or a MIDI controller.

![Sonvalt playing the "Spectral Drift" preset](docs/screenshot.png)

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
- Arpeggiator (7 patterns, octaves, gate, swing, latch) and a 32-step sequencer with piano roll.
- MIDI input: sustain pedal, channel and polyphonic aftertouch, CC74, MIDI Learn on any knob, full MPE support.
- Computer keyboard: `A`–`;` white keys, `W E T Y U O P` black keys, `Z`/`X` octave.

**Effects**
- Reorderable rack (drag the panel titles): Distortion, Filter, Chorus, Phaser, Dimension, Delay (synced, ping-pong), Reverb, EQ, Multiband and Compressor, plus a safety limiter on the output.

**Presets and app**
- 26 tagged factory presets and a browser with search and tag filters.
- User presets are saved in the browser. Edited wavetables and samples are embedded in the preset, and presets can be exported and imported as `.sonvalt.json`.
- Installable as a PWA and works offline once loaded.

## Running

Browsers only allow AudioWorklet and ES modules over HTTP, so serve the folder instead of opening `index.html` directly:

```bash
python3 serve.py 5173
```

Then open <http://localhost:5173> and click **Power on**. `serve.py` disables caching so code changes are picked up on reload. Any static file server works too.

Recommended browsers: recent Chrome, Edge or Firefox. Safari plays audio but has no Web MIDI.

## WebAssembly kernel

The unison wavetable oscillator runs in a WebAssembly SIMD kernel (`dsp/dsp.zig`, compiled to `js/sonvalt-dsp.wasm`). In a heavy benchmark it is about 1.7× faster than the JavaScript path. If the kernel is unavailable, the engine falls back to JavaScript automatically, and you can switch between the two on the GLOBAL page.

To rebuild it (requires [Zig](https://ziglang.org) 0.14 or newer):

```bash
sh dsp/build.sh
```

## Project structure

```
index.html              App shell
css/style.css           Styles
js/main.js              UI, state, presets, MIDI and audio graph
js/synth-processor.js   AudioWorklet engine (voices, oscillators, filters, envelopes, LFOs, arp/seq)
js/wavetables.js        Wavetable generation, mipmapping, serialization, spectral resynthesis
js/params.js            Parameter definitions and modulation sources/destinations
js/fx.js                Effects rack
js/presets.js           Factory presets
js/ui.js                Knob component
js/wtedit.js            Wavetable editor
js/seq.js               Step sequencer editor
js/browser.js           Preset browser
dsp/                    WebAssembly kernel source (Zig)
sw.js, manifest.webmanifest, icons/   PWA files
serve.py                Development server
```

## License

[MIT](LICENSE)
