class BitcrushProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.bits = 8
    this.hold = 6
    this.phase = 0
    this.lastL = 0
    this.lastR = 0
    this.port.onmessage = (event) => {
      const data = event.data || {}
      if (data.bits) this.bits = data.bits
      if (data.hold) this.hold = data.hold
    }
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const output = outputs[0]
    if (!input || !input[0] || !output || !output[0]) return true
    const left = input[0]
    const right = input[1] || input[0]
    const outL = output[0]
    const outR = output[1] || output[0]
    const steps = Math.pow(2, this.bits)
    const hold = Math.max(1, this.hold | 0)
    for (let i = 0; i < left.length; i++) {
      if (this.phase % hold === 0) {
        this.lastL = Math.round(left[i] * steps) / steps
        this.lastR = Math.round(right[i] * steps) / steps
      }
      outL[i] = this.lastL
      if (output[1]) outR[i] = this.lastR
      this.phase++
    }
    return true
  }
}

registerProcessor('bitcrush-processor', BitcrushProcessor)
