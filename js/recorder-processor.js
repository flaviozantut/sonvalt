// Records its stereo input and posts it to the main thread in chunks (transferred, not copied).
// Outputs silence; the node is connected to the destination through a muted gain only so that
// every browser keeps pulling it.
const CHUNK = 16384;

class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.alloc();
    this.port.onmessage = (e) => {
      if (e.data === 'start') { this.alloc(); this.on = true; }
      else if (e.data === 'stop') { this.on = false; this.flush(true); }
    };
  }
  alloc() { this.L = new Float32Array(CHUNK); this.R = new Float32Array(CHUNK); this.n = 0; }
  flush(last) {
    const L = this.L.slice(0, this.n), R = this.R.slice(0, this.n);
    this.port.postMessage({ L, R, last }, [L.buffer, R.buffer]);
    this.alloc();
  }
  process(inputs) {
    if (!this.on) return true;
    const inp = inputs[0];
    const l = inp[0], r = inp[1] || inp[0];
    if (!l) return true;   // input not connected yet
    for (let i = 0; i < l.length; i++) {
      this.L[this.n] = l[i];
      this.R[this.n] = r[i];
      if (++this.n === CHUNK) this.flush(false);
    }
    return true;
  }
}
registerProcessor('sonvalt-recorder', RecorderProcessor);
