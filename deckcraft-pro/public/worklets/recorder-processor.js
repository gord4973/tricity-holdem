class RecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.active = false
    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'start') this.active = true
      if (event.data && event.data.type === 'stop') this.active = false
    }
  }

  process(inputs) {
    if (!this.active) return true
    const input = inputs[0]
    if (!input || !input[0]) return true
    const left = input[0]
    const right = input[1] || input[0]
    this.port.postMessage({
      type: 'data',
      l: left.slice(0),
      r: right.slice(0),
    })
    return true
  }
}

registerProcessor('recorder-processor', RecorderProcessor)
