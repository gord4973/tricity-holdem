import type { EqBand, StemId } from './types'
import { EQ_BANDS, STEM_IDS } from './types'

function biquad(ctx: AudioContext, type: BiquadFilterType, frequency: number, q = 0.707) {
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.frequency.value = frequency
  filter.Q.value = q
  return filter
}

export class StemSplitter {
  readonly input: GainNode
  readonly output: GainNode
  levels: Record<StemId, number> = { drums: 1, bass: 1, vocals: 1, inst: 1 }
  mute: Record<StemId, boolean> = { drums: false, bass: false, vocals: false, inst: false }
  solo: Record<StemId, boolean> = { drums: false, bass: false, vocals: false, inst: false }
  private dry: GainNode
  private gains: Record<StemId, GainNode>

  constructor(private ctx: AudioContext) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.dry = ctx.createGain()
    this.input.connect(this.dry)
    this.dry.connect(this.output)

    const lp = biquad(ctx, 'lowpass', 170)
    const hp = biquad(ctx, 'highpass', 4200)
    this.input.connect(lp)
    this.input.connect(hp)

    const delay = ctx.createDelay(0.05)
    delay.delayTime.value = 0.012
    lp.connect(delay)

    const drums = ctx.createGain()
    const invDelay = ctx.createGain()
    invDelay.gain.value = -1
    lp.connect(drums)
    delay.connect(invDelay)
    invDelay.connect(drums)
    hp.connect(drums)

    const mid = ctx.createGain()
    const invLp = ctx.createGain()
    const invHp = ctx.createGain()
    invLp.gain.value = -1
    invHp.gain.value = -1
    this.input.connect(mid)
    lp.connect(invLp)
    hp.connect(invHp)
    invLp.connect(mid)
    invHp.connect(mid)

    const split = ctx.createChannelSplitter(2)
    mid.connect(split)

    const vocal = ctx.createChannelMerger(2)
    const vL = ctx.createGain()
    const vR = ctx.createGain()
    vL.gain.value = 0.5
    vR.gain.value = 0.5
    split.connect(vL, 0)
    split.connect(vR, 1)
    vL.connect(vocal, 0, 0)
    vR.connect(vocal, 0, 0)
    vL.connect(vocal, 0, 1)
    vR.connect(vocal, 0, 1)

    const inst = ctx.createChannelMerger(2)
    const lFromL = ctx.createGain()
    const lFromR = ctx.createGain()
    const rFromL = ctx.createGain()
    const rFromR = ctx.createGain()
    lFromL.gain.value = 0.5
    lFromR.gain.value = -0.5
    rFromL.gain.value = -0.5
    rFromR.gain.value = 0.5
    split.connect(lFromL, 0)
    split.connect(lFromR, 1)
    split.connect(rFromL, 0)
    split.connect(rFromR, 1)
    lFromL.connect(inst, 0, 0)
    lFromR.connect(inst, 0, 0)
    rFromL.connect(inst, 0, 1)
    rFromR.connect(inst, 0, 1)

    this.gains = {
      drums: ctx.createGain(),
      bass: ctx.createGain(),
      vocals: ctx.createGain(),
      inst: ctx.createGain(),
    }
    drums.connect(this.gains.drums)
    delay.connect(this.gains.bass)
    vocal.connect(this.gains.vocals)
    inst.connect(this.gains.inst)
    for (const id of STEM_IDS) this.gains[id].connect(this.output)
    this.apply()
  }

  setLevel(id: StemId, level: number) {
    this.levels[id] = Math.max(0, Math.min(1.5, level))
    this.apply()
  }

  setMute(id: StemId, mute: boolean) {
    this.mute[id] = mute
    if (mute) this.solo[id] = false
    this.apply()
  }

  setSolo(id: StemId, solo: boolean) {
    this.solo[id] = solo
    if (solo) this.mute[id] = false
    this.apply()
  }

  private apply() {
    const now = this.ctx.currentTime
    const tau = 0.012
    const anySolo = STEM_IDS.some((id) => this.solo[id])
    const effective = (id: StemId) => (this.mute[id] ? 0 : this.levels[id])
    if (anySolo) {
      this.dry.gain.setTargetAtTime(0, now, tau)
      for (const id of STEM_IDS) {
        const level = this.solo[id] ? effective(id) : 0
        this.gains[id].gain.setTargetAtTime(level, now, tau)
      }
      return
    }
    const pristine = STEM_IDS.every((id) => Math.abs(effective(id) - 1) < 0.004)
    this.dry.gain.setTargetAtTime(1, now, tau)
    for (const id of STEM_IDS) {
      this.gains[id].gain.setTargetAtTime(pristine ? 0 : effective(id) - 1, now, tau)
    }
  }
}

export class Isolator {
  readonly input: GainNode
  readonly output: GainNode
  knobs: Record<EqBand, number> = { low: 0.5, mid: 0.5, high: 0.5 }
  kill: Record<EqBand, boolean> = { low: false, mid: false, high: false }
  private gains: Record<EqBand, GainNode>

  constructor(private ctx: AudioContext) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    const lp = biquad(ctx, 'lowpass', 280)
    const hp = biquad(ctx, 'highpass', 3000)
    this.input.connect(lp)
    this.input.connect(hp)
    const mid = ctx.createGain()
    const invLp = ctx.createGain()
    const invHp = ctx.createGain()
    invLp.gain.value = -1
    invHp.gain.value = -1
    this.input.connect(mid)
    lp.connect(invLp)
    hp.connect(invHp)
    invLp.connect(mid)
    invHp.connect(mid)
    this.gains = {
      low: ctx.createGain(),
      mid: ctx.createGain(),
      high: ctx.createGain(),
    }
    lp.connect(this.gains.low)
    mid.connect(this.gains.mid)
    hp.connect(this.gains.high)
    for (const band of EQ_BANDS) this.gains[band].connect(this.output)
    this.apply()
  }

  set(band: EqBand, knob: number) {
    this.knobs[band] = Math.max(0, Math.min(1, knob))
    this.apply()
  }

  setKill(band: EqBand, killed: boolean) {
    this.kill[band] = killed
    this.apply()
  }

  private apply() {
    const now = this.ctx.currentTime
    for (const band of EQ_BANDS) {
      const knob = this.knobs[band]
      let gain = 1
      if (this.kill[band]) gain = 0
      else if (knob <= 0.5) gain = knob / 0.5
      else gain = 1 + (knob - 0.5) * 2
      this.gains[band].gain.setTargetAtTime(gain, now, 0.012)
    }
  }
}

export class ColorFilter {
  readonly input: GainNode
  readonly output: GainNode
  value = 0.5
  private dry: GainNode
  private wet: GainNode
  private filter: BiquadFilterNode

  constructor(private ctx: AudioContext) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.dry = ctx.createGain()
    this.wet = ctx.createGain()
    this.filter = ctx.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.frequency.value = 20000
    this.filter.Q.value = 0.707
    this.input.connect(this.dry)
    this.dry.connect(this.output)
    this.input.connect(this.filter)
    this.filter.connect(this.wet)
    this.wet.connect(this.output)
    this.wet.gain.value = 0
  }

  set(value: number) {
    this.value = Math.max(0, Math.min(1, value))
    const now = this.ctx.currentTime
    const dist = Math.min(1, Math.abs(this.value - 0.5) * 8)
    this.dry.gain.setTargetAtTime(1 - dist, now, 0.01)
    this.wet.gain.setTargetAtTime(dist, now, 0.01)
    if (this.value < 0.5) {
      const t = this.value / 0.5
      this.filter.type = 'lowpass'
      this.filter.frequency.setTargetAtTime(150 * Math.pow(18000 / 150, t), now, 0.012)
      this.filter.Q.setTargetAtTime(0.7 + (1 - t) * 4.5, now, 0.012)
    } else {
      const t = (this.value - 0.5) / 0.5
      this.filter.type = 'highpass'
      this.filter.frequency.setTargetAtTime(40 * Math.pow(8000 / 40, t), now, 0.012)
      this.filter.Q.setTargetAtTime(0.7 + t * 4.5, now, 0.012)
    }
  }
}
