import type { FxAssign, FxType } from './types'

const FX_TYPES: FxType[] = ['echo', 'reverb', 'flanger', 'phaser', 'bitcrush', 'filter', 'delay', 'pingpong', 'spiral', 'trans', 'pitch', 'roll', 'sliproll', 'vinylbrake', 'helix']

function makeImpulse(ctx: AudioContext, seconds: number) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds))
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < length; i++) {
      const t = i / length
      const tap = i % Math.floor(ctx.sampleRate * 0.023) === 0 ? 0.4 : 1
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.4) * tap * (channel === 0 ? 1 : 0.85)
    }
  }
  return buffer
}

function bitCurve(bits: number) {
  const n = 512
  const curve = new Float32Array(n)
  const steps = Math.pow(2, bits)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = Math.round(x * steps) / steps
  }
  return curve
}

export class FXUnit {
  readonly input: GainNode
  readonly output: GainNode
  type: FxType = 'echo'
  mix = 0.4
  division = 0.5
  on = false
  assign: FxAssign = 'A'
  private dry: GainNode
  private wet: GainNode
  private wetIn: GainNode
  private delay: DelayNode
  private feedback: GainNode
  private delayFilter: BiquadFilterNode
  private predelay: DelayNode
  private convolver: ConvolverNode
  private impulses: AudioBuffer[]
  private flanger: DelayNode
  private flangerLfo: OscillatorNode
  private phaser: BiquadFilterNode[]
  private phaserLfo: OscillatorNode
  private crusher: AudioNode
  private crusherWorklet: AudioWorkletNode | null = null
  private sweep: BiquadFilterNode
  private sweepLfo: OscillatorNode
  private sweepDepth: GainNode
  private ping: DelayNode
  private pong: DelayNode
  private pingFb: GainNode
  private pongFb: GainNode
  private pingMerge: ChannelMergerNode
  private spiral: DelayNode
  private spiralFb: GainNode
  private spiralShift: DelayNode
  private trans: GainNode
  private transLfo: OscillatorNode
  private pitchDelay: DelayNode
  private pitchLfo: OscillatorNode
  private roll: DelayNode
  private rollFb: GainNode
  private currentTap: AudioNode | null = null
  private bpm = 124

  constructor(
    private ctx: AudioContext,
    index: number,
    bitcrushAvailable: boolean,
  ) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.dry = ctx.createGain()
    this.wet = ctx.createGain()
    this.wetIn = ctx.createGain()
    this.input.connect(this.dry)
    this.dry.connect(this.output)
    this.input.connect(this.wetIn)
    this.wet.connect(this.output)

    this.delay = ctx.createDelay(4)
    this.feedback = ctx.createGain()
    this.feedback.gain.value = 0.42
    this.delayFilter = ctx.createBiquadFilter()
    this.delayFilter.type = 'lowpass'
    this.delayFilter.frequency.value = 4800
    this.delay.connect(this.delayFilter)
    this.delayFilter.connect(this.feedback)
    this.feedback.connect(this.delay)

    this.predelay = ctx.createDelay(1)
    this.convolver = ctx.createConvolver()
    this.impulses = [makeImpulse(ctx, 0.7), makeImpulse(ctx, 1.5), makeImpulse(ctx, 2.6)]
    this.convolver.buffer = this.impulses[1]
    this.predelay.connect(this.convolver)

    this.flanger = ctx.createDelay(0.03)
    this.flanger.delayTime.value = 0.004
    const flangerFb = ctx.createGain()
    flangerFb.gain.value = 0.35
    this.flanger.connect(flangerFb)
    flangerFb.connect(this.flanger)
    this.flangerLfo = ctx.createOscillator()
    this.flangerLfo.type = 'sine'
    const flangerDepth = ctx.createGain()
    flangerDepth.gain.value = 0.0025
    this.flangerLfo.connect(flangerDepth)
    flangerDepth.connect(this.flanger.delayTime)
    this.flangerLfo.start()

    this.phaser = [0, 1, 2, 3].map((i) => {
      const filter = ctx.createBiquadFilter()
      filter.type = 'allpass'
      filter.frequency.value = 900 + i * 220
      filter.Q.value = 0.8
      return filter
    })
    this.phaser[0].connect(this.phaser[1])
    this.phaser[1].connect(this.phaser[2])
    this.phaser[2].connect(this.phaser[3])
    this.phaserLfo = ctx.createOscillator()
    this.phaserLfo.type = 'sine'
    const phaserDepth = ctx.createGain()
    phaserDepth.gain.value = 480
    this.phaserLfo.connect(phaserDepth)
    for (const filter of this.phaser) phaserDepth.connect(filter.frequency)
    this.phaserLfo.start()

    if (bitcrushAvailable) {
      this.crusherWorklet = new AudioWorkletNode(ctx, 'bitcrush-processor')
      this.crusher = this.crusherWorklet
    } else {
      const shaper = ctx.createWaveShaper()
      shaper.curve = bitCurve(6)
      shaper.oversample = '2x'
      this.crusher = shaper
    }

    this.sweep = ctx.createBiquadFilter()
    this.sweep.type = 'lowpass'
    this.sweep.frequency.value = 4200
    this.sweep.Q.value = 7
    this.sweepLfo = ctx.createOscillator()
    this.sweepLfo.type = 'triangle'
    this.sweepDepth = ctx.createGain()
    this.sweepDepth.gain.value = 2800
    this.sweepLfo.connect(this.sweepDepth)
    this.sweepDepth.connect(this.sweep.frequency)
    this.sweepLfo.start()

    this.ping = ctx.createDelay(4)
    this.pong = ctx.createDelay(4)
    this.pingFb = ctx.createGain()
    this.pongFb = ctx.createGain()
    this.pingFb.gain.value = 0.45
    this.pongFb.gain.value = 0.45
    this.ping.connect(this.pingFb)
    this.pingFb.connect(this.pong)
    this.pong.connect(this.pongFb)
    this.pongFb.connect(this.ping)
    this.pingMerge = ctx.createChannelMerger(2)
    this.ping.connect(this.pingMerge, 0, 0)
    this.pong.connect(this.pingMerge, 0, 1)

    this.spiral = ctx.createDelay(4)
    this.spiralFb = ctx.createGain()
    this.spiralFb.gain.value = 0.5
    this.spiralShift = ctx.createDelay(0.04)
    this.spiralShift.delayTime.value = 0.012
    this.spiral.connect(this.spiralShift)
    this.spiralShift.connect(this.spiralFb)
    this.spiralFb.connect(this.spiral)

    this.trans = ctx.createGain()
    this.transLfo = ctx.createOscillator()
    this.transLfo.type = 'square'
    const transDepth = ctx.createGain()
    transDepth.gain.value = 0.5
    this.trans.gain.value = 0.5
    this.transLfo.connect(transDepth)
    transDepth.connect(this.trans.gain)
    this.transLfo.start()

    this.pitchDelay = ctx.createDelay(0.08)
    this.pitchDelay.delayTime.value = 0.02
    this.pitchLfo = ctx.createOscillator()
    this.pitchLfo.type = 'sawtooth'
    const pitchDepth = ctx.createGain()
    pitchDepth.gain.value = 0.012
    this.pitchLfo.connect(pitchDepth)
    pitchDepth.connect(this.pitchDelay.delayTime)
    this.pitchLfo.start()

    this.roll = ctx.createDelay(4)
    this.rollFb = ctx.createGain()
    this.rollFb.gain.value = 0.98
    this.roll.connect(this.rollFb)
    this.rollFb.connect(this.roll)

    this.assign = index === 0 ? 'A' : 'B'
    this.type = index === 0 ? 'echo' : 'filter'
    this.applyMix()
    this.connectWet()
    this.applyTime()
  }

  setBpm(bpm: number) {
    this.bpm = Math.max(40, bpm)
    this.applyTime()
  }

  setType(type: FxType) {
    if (!FX_TYPES.includes(type)) return
    this.type = type
    this.connectWet()
    this.applyTime()
    this.applyMix()
  }

  setMix(mix: number) {
    this.mix = Math.max(0, Math.min(1, mix))
    this.applyMix()
  }

  setOn(on: boolean) {
    this.on = on
    this.applyMix()
  }

  setDivision(division: number) {
    this.division = division
    this.applyTime()
  }

  private applyMix() {
    const now = this.ctx.currentTime
    const wet = this.on ? this.mix : 0
    const dry = this.on ? (this.type === 'sliproll' || this.type === 'trans' ? 0.08 : 1 - this.mix) : 1
    this.wet.gain.setTargetAtTime(wet, now, 0.01)
    this.dry.gain.setTargetAtTime(dry, now, 0.01)
  }

  private applyTime() {
    const beat = 60 / this.bpm
    const time = Math.max(0.01, Math.min(3.8, beat * this.division))
    const now = this.ctx.currentTime
    this.delay.delayTime.setTargetAtTime(time, now, 0.02)
    this.ping.delayTime.setTargetAtTime(time, now, 0.02)
    this.pong.delayTime.setTargetAtTime(time, now, 0.02)
    this.spiral.delayTime.setTargetAtTime(time, now, 0.02)
    this.roll.delayTime.setTargetAtTime(Math.max(0.04, time), now, 0.02)
    this.transLfo.frequency.setTargetAtTime(Math.max(0.5, 1 / Math.max(0.05, time)), now, 0.03)
    this.pitchLfo.frequency.setTargetAtTime(Math.max(2, 8 + this.mix * 18), now, 0.03)
    this.predelay.delayTime.setTargetAtTime(Math.min(0.08, time * 0.25), now, 0.02)
    const lfo = Math.max(0.05, Math.min(12, 1 / Math.max(0.05, time)))
    this.flangerLfo.frequency.setTargetAtTime(lfo, now, 0.03)
    this.phaserLfo.frequency.setTargetAtTime(Math.max(0.04, lfo * 0.5), now, 0.03)
    this.sweepLfo.frequency.setTargetAtTime(Math.max(0.04, lfo * 0.5), now, 0.03)
    const impulseIndex = this.division < 0.4 ? 0 : this.division > 1.5 ? 2 : 1
    if (this.convolver.buffer !== this.impulses[impulseIndex]) this.convolver.buffer = this.impulses[impulseIndex]
    const hold = Math.max(1, Math.round(2 + this.division * 10))
    const bits = this.division < 0.4 ? 5 : this.division > 1 ? 10 : 7
    this.crusherWorklet?.port.postMessage({ bits, hold })
    if (!this.crusherWorklet && this.crusher instanceof WaveShaperNode) {
      this.crusher.curve = bitCurve(bits)
    }
  }

  private connectWet() {
    try {
      this.wetIn.disconnect()
    } catch {
      /* already disconnected */
    }
    if (this.currentTap) {
      try {
        this.currentTap.disconnect(this.wet)
      } catch {
        /* tap was not connected */
      }
    }
    this.feedback.gain.value = this.type === 'delay' ? 0.08 : 0.42
    this.rollFb.gain.value = this.type === 'helix' ? 0.72 : 0.98
    if (this.type === 'echo' || this.type === 'delay') {
      this.wetIn.connect(this.delay)
      this.delayFilter.connect(this.wet)
      this.currentTap = this.delayFilter
    } else if (this.type === 'pingpong') {
      this.wetIn.connect(this.ping)
      this.pingMerge.connect(this.wet)
      this.currentTap = this.pingMerge
    } else if (this.type === 'spiral') {
      this.wetIn.connect(this.spiral)
      this.spiralShift.connect(this.wet)
      this.currentTap = this.spiralShift
    } else if (this.type === 'trans') {
      this.wetIn.connect(this.trans)
      this.trans.connect(this.wet)
      this.currentTap = this.trans
    } else if (this.type === 'pitch') {
      this.wetIn.connect(this.pitchDelay)
      this.pitchDelay.connect(this.wet)
      this.currentTap = this.pitchDelay
    } else if (this.type === 'roll' || this.type === 'sliproll' || this.type === 'helix') {
      this.wetIn.connect(this.roll)
      this.roll.connect(this.wet)
      this.currentTap = this.roll
    } else if (this.type === 'vinylbrake') {
      this.wetIn.connect(this.delay)
      this.delayFilter.connect(this.wet)
      this.currentTap = this.delayFilter
    } else if (this.type === 'reverb') {
      this.wetIn.connect(this.predelay)
      this.convolver.connect(this.wet)
      this.currentTap = this.convolver
    } else if (this.type === 'flanger') {
      this.wetIn.connect(this.flanger)
      this.flanger.connect(this.wet)
      this.currentTap = this.flanger
    } else if (this.type === 'phaser') {
      this.wetIn.connect(this.phaser[0])
      this.phaser[3].connect(this.wet)
      this.currentTap = this.phaser[3]
    } else if (this.type === 'bitcrush') {
      this.wetIn.connect(this.crusher)
      this.crusher.connect(this.wet)
      this.currentTap = this.crusher
    } else {
      this.wetIn.connect(this.sweep)
      this.sweep.connect(this.wet)
      this.currentTap = this.sweep
    }
  }
}
