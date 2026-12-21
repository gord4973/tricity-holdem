'use strict';
// Downsample mic audio to 16 kHz mono and post ~50 ms Float32 chunks to the main thread.
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.acc = 0;
    this.chunk = 800;
    this.buf = new Float32Array(this.chunk);
    this.n = 0;
    this.live = true;
    this.port.onmessage = e => { if (e.data && e.data.live != null) this.live = !!e.data.live; };
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input || !this.live) return true;
    for (let i = 0; i < input.length; i++) {
      this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        this.buf[this.n++] = input[i];
        if (this.n >= this.chunk) {
          this.port.postMessage(this.buf.slice(0));
          this.n = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('karaokee-pcm-capture', PcmCaptureProcessor);
