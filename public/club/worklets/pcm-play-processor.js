'use strict';
// Jitter-buffered 16 kHz PCM player. Main thread posts Float32 frames; this node resamples to context rate.
class PcmPlayProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.srcRate = 16000;
    this.queue = [];
    this.qi = 0;
    this.cur = 0;
    this.next = 0;
    this.have = false;
    this.frac = 0;
    this.primed = false;
    this.port.onmessage = e => {
      const pcm = e.data && e.data.pcm;
      if (!pcm || !pcm.length) return;
      this.queue.push(pcm);
      while (this.queue.length > 16) { this.queue.shift(); this.qi = 0; }
    };
  }
  pull() {
    while (this.queue.length) {
      const frame = this.queue[0];
      if (this.qi < frame.length) return frame[this.qi++];
      this.queue.shift();
      this.qi = 0;
    }
    return 0;
  }
  process(_, outputs) {
    const out = outputs[0] && outputs[0][0];
    if (!out) return true;
    if (!this.primed) {
      let queued = 0;
      for (const f of this.queue) queued += f.length;
      if (queued < 1600) { out.fill(0); return true; }
      this.primed = true;
      this.cur = this.pull();
      this.next = this.pull();
      this.have = true;
    }
    const step = this.srcRate / sampleRate;
    for (let i = 0; i < out.length; i++) {
      if (!this.have) { out[i] = 0; continue; }
      out[i] = this.cur + (this.next - this.cur) * this.frac;
      this.frac += step;
      while (this.frac >= 1) {
        this.frac -= 1;
        this.cur = this.next;
        this.next = this.pull();
      }
    }
    if (!this.queue.length && this.next === 0 && this.cur === 0) this.primed = false;
    return true;
  }
}
registerProcessor('karaokee-pcm-play', PcmPlayProcessor);
