/** Main-thread deck voice used when AudioWorklet is unavailable. */
export class FallbackVoice {
  private L: Float32Array | null = null
  private R: Float32Array | null = null
  private n = 0
  private playhead = 0
  private slip = 0
  private mark = 0
  private marking = false
  private playing = false
  private tempo = 1
  private scratching = false
  private scratchRate = 0
  private coast = false
  private bend = 0
  private braking = false
  private vel = 0
  private loopOn = false
  private loopA = 0
  private loopB = 0
  private slipOn = false
  private reverse = false
  private env = 0
  private hitEnd = false
  onPos: ((playhead: number, slip: number, playing: boolean) => void) | null = null
  onStop: (() => void) | null = null
  private blocks = 0

  handle(msg: Record<string, unknown>) {
    switch (msg.type) {
      case 'buffer':
        this.L = msg.left as Float32Array
        this.R = (msg.right as Float32Array) || this.L
        this.n = this.L?.length || 0
        this.playhead = 0
        this.slip = 0
        this.vel = 0
        this.env = 0
        this.playing = false
        break
      case 'playing':
        this.playing = !!msg.value
        if (this.playing) {
          this.coast = false
          this.vel = this.tempo * (1 + this.bend)
        } else {
          this.coast = false
          this.vel = 0
        }
        break
      case 'tempo':
        this.tempo = Number(msg.value) || 1
        break
      case 'scratch':
        this.scratching = !!msg.active
        if (msg.rate != null) this.scratchRate = Number(msg.rate)
        if (this.scratching) this.coast = false
        else this.coast = !this.playing && !this.slipOn
        break
      case 'bend':
        this.bend = Number(msg.value) || 0
        break
      case 'brake':
        this.braking = !!msg.value
        break
      case 'seek':
        this.playhead = this.clamp(Number(msg.sample) || 0)
        this.slip = this.playhead
        this.mark = this.playhead
        this.coast = false
        break
      case 'loop':
        this.loopOn = !!msg.enabled
        this.loopA = Number(msg.start) || 0
        this.loopB = Number(msg.end) || 0
        if (this.loopB <= this.loopA + 16) this.loopOn = false
        break
      case 'slip':
        this.slipOn = !!msg.value
        if (this.slipOn) this.slip = this.playhead
        break
      case 'reverse':
        this.reverse = !!msg.value
        break
      case 'mark':
        this.mark = this.playhead
        this.marking = true
        break
      case 'returnMark':
        this.playhead = this.slipOn ? this.slip : this.mark
        this.marking = false
        break
      case 'returnSlip':
        this.playhead = this.slip
        break
      default:
        break
    }
  }

  process(outL: Float32Array, outR: Float32Array, sampleRate: number) {
    if (!this.L || !this.n) {
      outL.fill(0)
      outR.fill(0)
      return
    }
    for (let i = 0; i < outL.length; i++) {
      if (this.playing) {
        this.slip += this.tempo * (1 + (this.scratching ? 0 : this.bend))
        if (this.slip > this.n - 2) this.slip = this.n - 2
        if (this.marking && !this.slipOn) this.mark += this.tempo
      }
      if (this.braking) {
        this.vel *= Math.exp(-3.4 / sampleRate)
        if (Math.abs(this.vel) < 0.02) {
          this.vel = 0
          this.braking = false
          this.playing = false
          this.hitEnd = true
        }
      } else if (this.scratching) this.vel += (this.scratchRate - this.vel) * 0.45
      else if (this.playing) this.vel += (this.tempo * (1 + this.bend) * (this.reverse ? -1 : 1) - this.vel) * 0.08
      else if (this.coast) {
        this.vel *= Math.exp(-2.1 / sampleRate)
        if (Math.abs(this.vel) < 0.02) {
          this.vel = 0
          this.coast = false
        }
      } else this.vel += -this.vel * 0.25

      const sL = this.read(this.L, this.playhead)
      const sR = this.read(this.R || this.L, this.playhead)
      this.advance(this.vel)
      const audible = this.playing || this.scratching || this.braking || Math.abs(this.vel) > 0.02
      this.env = audible ? Math.min(1, this.env + 0.03) : Math.max(0, this.env - 0.08)
      outL[i] = sL * this.env
      outR[i] = sR * this.env
    }
    this.blocks++
    if ((this.blocks & 1) === 0) this.onPos?.(this.playhead / sampleRate, this.slip / sampleRate, this.playing)
    if (this.hitEnd) {
      this.hitEnd = false
      this.onStop?.()
    }
  }

  private clamp(sample: number) {
    return Math.max(0, Math.min(Math.max(0, this.n - 2), sample))
  }

  private advance(amount: number) {
    this.playhead += amount
    if (this.loopOn) {
      const len = this.loopB - this.loopA
      if (len > 16) {
        let guard = 0
        while (this.playhead >= this.loopB && guard < 8) {
          this.playhead -= len
          guard++
        }
        while (this.playhead < this.loopA && guard < 16) {
          this.playhead += len
          guard++
        }
      }
      return
    }
    if (this.playhead >= this.n - 2) {
      this.playhead = Math.max(0, this.n - 2)
      if (!this.scratching) {
        this.playing = false
        this.vel = 0
        this.hitEnd = true
      }
    } else if (this.playhead < 0) {
      this.playhead = 0
    }
  }

  private read(buf: Float32Array, pos: number) {
    if (pos <= 0) return buf[0] || 0
    if (pos >= buf.length - 1) return buf[buf.length - 1] || 0
    const i = Math.floor(pos)
    const f = pos - i
    const a = buf[Math.max(0, i - 1)]
    const b = buf[i]
    const c = buf[Math.min(buf.length - 1, i + 1)]
    const d = buf[Math.min(buf.length - 1, i + 2)]
    const c1 = 0.5 * (c - a)
    const c2 = a - 2.5 * b + 2 * c - 0.5 * d
    const c3 = 0.5 * (d - a) + 1.5 * (b - c)
    return ((c3 * f + c2) * f + c1) * f + b
  }
}
