import type { ColorFxId } from './types'

function noiseBuffer(ctx: AudioContext) {
  const length = ctx.sampleRate * 2
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}

export class ColorFx {
  readonly input: GainNode
  readonly output: GainNode
  type: ColorFxId = 'none'
  color = 0.5
  param = 0.5
  private dry: GainNode
  private wet: GainNode
  private send: GainNode
  private space: ConvolverNode
  private spaceFilter: BiquadFilterNode
  private echo: DelayNode
  private echoFb: GainNode
  private echoFilter: BiquadFilterNode
  private sweep: BiquadFilterNode
  private noiseGain: GainNode
  private noiseFilter: BiquadFilterNode
  private noise: AudioBufferSourceNode | null = null
  private crush: WaveShaperNode
  private crushFilter: BiquadFilterNode
  private current: AudioNode | null = null

  constructor(private ctx: AudioContext) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.dry = ctx.createGain()
    this.wet = ctx.createGain()
    this.send = ctx.createGain()
    this.input.connect(this.dry)
    this.dry.connect(this.output)
    this.input.connect(this.send)
    this.wet.connect(this.output)
    this.wet.gain.value = 0

    this.spaceFilter = ctx.createBiquadFilter()
    this.spaceFilter.type = 'bandpass'
    this.spaceFilter.frequency.value = 1800
    this.space = ctx.createConvolver()
    this.space.buffer = this.impulse(1.4)
    this.spaceFilter.connect(this.space)

    this.echo = ctx.createDelay(1.5)
    this.echo.delayTime.value = 0.28
    this.echoFb = ctx.createGain()
    this.echoFb.gain.value = 0.35
    this.echoFilter = ctx.createBiquadFilter()
    this.echoFilter.type = 'bandpass'
    this.echoFilter.frequency.value = 1200
    this.echo.connect(this.echoFilter)
    this.echoFilter.connect(this.echoFb)
    this.echoFb.connect(this.echo)

    this.sweep = ctx.createBiquadFilter()
    this.sweep.type = 'bandpass'
    this.sweep.frequency.value = 1200
    this.sweep.Q.value = 1.2

    this.noiseFilter = ctx.createBiquadFilter()
    this.noiseFilter.type = 'bandpass'
    this.noiseFilter.frequency.value = 2400
    this.noiseGain = ctx.createGain()
    this.noiseGain.gain.value = 0
    this.noiseFilter.connect(this.noiseGain)

    this.crush = ctx.createWaveShaper()
    this.crush.curve = crushCurve(6)
    this.crushFilter = ctx.createBiquadFilter()
    this.crushFilter.type = 'highpass'
    this.crushFilter.frequency.value = 40
    this.crush.connect(this.crushFilter)

    this.apply()
  }

  set(type: ColorFxId, color: number, param: number) {
    this.type = type
    this.color = Math.max(0, Math.min(1, color))
    this.param = Math.max(0, Math.min(1, param))
    this.apply()
  }

  private apply() {
    const now = this.ctx.currentTime
    const amount = this.type === 'none' || this.type === 'filter' ? 0 : Math.min(1, Math.abs(this.color - 0.5) * 2)
    this.dry.gain.setTargetAtTime(1 - amount * 0.35, now, 0.02)
    this.wet.gain.setTargetAtTime(amount, now, 0.02)
    this.connectWet()
    if (this.type === 'space') {
      this.spaceFilter.frequency.setTargetAtTime(this.color < 0.5 ? 3200 : 420, now, 0.03)
      this.space.buffer = this.impulse(0.6 + this.param * 2.2)
    } else if (this.type === 'dubecho') {
      this.echo.delayTime.setTargetAtTime(0.18 + this.param * 0.42, now, 0.03)
      this.echoFb.gain.setTargetAtTime(0.15 + this.param * 0.7, now, 0.03)
      this.echoFilter.frequency.setTargetAtTime(this.color < 0.5 ? 900 : 4200, now, 0.03)
    } else if (this.type === 'sweep') {
      const t = this.color
      this.sweep.type = t < 0.5 ? 'lowpass' : 'bandpass'
      this.sweep.frequency.setTargetAtTime(t < 0.5 ? 180 + t * 8000 : 400 + (t - 0.5) * 6000, now, 0.02)
      this.sweep.Q.setTargetAtTime(0.8 + this.param * 8, now, 0.02)
    } else if (this.type === 'noise') {
      this.ensureNoise()
      this.noiseGain.gain.setTargetAtTime(amount * (0.05 + this.param * 0.35), now, 0.02)
      this.noiseFilter.frequency.setTargetAtTime(300 + this.color * 6000, now, 0.03)
    } else if (this.type === 'crush') {
      const bits = this.color < 0.5 ? 4 + this.color * 8 : 6
      this.crush.curve = crushCurve(bits)
      this.crushFilter.frequency.setTargetAtTime(this.color > 0.5 ? 200 + (this.color - 0.5) * 4000 : 30, now, 0.02)
    }
  }

  private connectWet() {
    try {
      this.send.disconnect()
    } catch {
      /* already disconnected */
    }
    if (this.current) {
      try {
        this.current.disconnect(this.wet)
      } catch {
        /* tap was not connected */
      }
    }
    this.noiseGain.disconnect()
    if (this.type === 'space') {
      this.send.connect(this.spaceFilter)
      this.space.connect(this.wet)
      this.current = this.space
    } else if (this.type === 'dubecho') {
      this.send.connect(this.echo)
      this.echoFilter.connect(this.wet)
      this.current = this.echoFilter
    } else if (this.type === 'sweep') {
      this.send.connect(this.sweep)
      this.sweep.connect(this.wet)
      this.current = this.sweep
    } else if (this.type === 'noise') {
      this.noiseGain.connect(this.wet)
      this.current = this.noiseGain
    } else if (this.type === 'crush') {
      this.send.connect(this.crush)
      this.crushFilter.connect(this.wet)
      this.current = this.crushFilter
    } else {
      this.current = null
    }
  }

  private ensureNoise() {
    if (this.noise) return
    const src = this.ctx.createBufferSource()
    src.buffer = noiseBuffer(this.ctx)
    src.loop = true
    src.connect(this.noiseFilter)
    src.start()
    this.noise = src
  }

  private impulse(seconds: number) {
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * seconds))
    const buffer = this.ctx.createBuffer(2, length, this.ctx.sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel)
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.2)
    }
    return buffer
  }
}

function crushCurve(bits: number) {
  const n = 256
  const curve = new Float32Array(n)
  const steps = Math.pow(2, Math.max(2, bits))
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = Math.round(x * steps) / steps
  }
  return curve
}
