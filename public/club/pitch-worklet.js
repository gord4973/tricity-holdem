'use strict';
// Granular pitch shifter. playbackRate-style tempo is applied by the caller via input hop;
// this processor shifts pitch by `semitones` while reading the incoming stream.
class PitchShiftProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(8192);
    this.w = 0;
    this.phase = 0;
    this.semi = 0;
    this.port.onmessage = e => { if (e.data && e.data.semitones != null) this.semi = e.data.semitones; };
  }
  process(inputs, outputs) {
    const input = inputs[0] && inputs[0][0];
    const out = outputs[0][0];
    if (!input || !out) return true;
    const ratio = Math.pow(2, this.semi / 12);
    const n = this.buf.length;
    for (let i = 0; i < input.length; i++) {
      this.buf[this.w] = input[i];
      // two-tap grain read
      const delay = 1024;
      let r = this.w - delay + this.phase;
      while (r < 0) r += n;
      const i0 = r | 0, frac = r - i0;
      const a = this.buf[i0 % n], b = this.buf[(i0 + 1) % n];
      out[i] = a + (b - a) * frac;
      this.phase += (ratio - 1);
      // wrap phase to keep the read head near the delay window
      if (this.phase > 512) this.phase -= 512;
      if (this.phase < -512) this.phase += 512;
      this.w = (this.w + 1) % n;
    }
    return true;
  }
}
registerProcessor('karaokee-pitch', PitchShiftProcessor);
