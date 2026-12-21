class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.L = null
    this.R = null
    this.n = 0
    this.playhead = 0
    this.slip = 0
    this.mark = 0
    this.marking = false
    this.playing = false
    this.tempo = 1
    this.scratching = false
    this.scratchRate = 0
    this.coast = false
    this.bend = 0
    this.braking = false
    this.vel = 0
    this.loopOn = false
    this.loopA = 0
    this.loopB = 0
    this.slipOn = false
    this.reverse = false
    this.keylock = false
    this.grainSize = 4096
    this.grains = [0, 1, 2, 3].map(() => ({ read: 0, age: 1e9 }))
    this.grainIndex = 0
    this.hopLeft = 0
    this.env = 0
    this.block = 0
    this.hitEnd = false
    this.port.onmessage = (event) => this.handle(event.data)
  }

  handle(msg) {
    switch (msg.type) {
      case 'buffer':
        this.L = msg.left
        this.R = msg.right && msg.right.length ? msg.right : msg.left
        this.n = this.L ? this.L.length : 0
        this.playhead = 0
        this.slip = 0
        this.mark = 0
        this.vel = 0
        this.env = 0
        this.playing = false
        this.hitEnd = false
        this.resetGrains()
        break
      case 'playing':
        this.playing = !!msg.value
        if (this.playing) {
          this.hitEnd = false
          this.coast = false
          if (!this.scratching && !this.braking) this.vel = this.tempo * (1 + this.bend)
        } else {
          this.coast = false
          this.vel = 0
        }
        break
      case 'tempo':
        this.tempo = Number.isFinite(msg.value) ? msg.value : 1
        break
      case 'scratch':
        this.scratching = !!msg.active
        if (msg.rate != null) this.scratchRate = msg.rate
        if (this.scratching) this.coast = false
        else this.coast = !this.playing && !this.slipOn
        break
      case 'bend':
        this.bend = msg.value || 0
        break
      case 'brake':
        this.braking = !!msg.value
        break
      case 'seek':
        this.playhead = this.clamp(msg.sample || 0)
        this.slip = this.playhead
        this.mark = this.playhead
        this.coast = false
        this.resetGrains()
        break
      case 'loop':
        this.loopOn = !!msg.enabled
        this.loopA = msg.start || 0
        this.loopB = msg.end || 0
        if (this.loopB <= this.loopA + 16) this.loopOn = false
        break
      case 'slip':
        this.slipOn = !!msg.value
        if (this.slipOn) this.slip = this.playhead
        break
      case 'reverse':
        this.reverse = !!msg.value
        this.resetGrains()
        break
      case 'keylock':
        this.keylock = !!msg.value
        this.vel = this.tempo * (1 + this.bend)
        this.resetGrains()
        break
      case 'mark':
        this.mark = this.playhead
        this.marking = true
        break
      case 'returnMark':
        this.playhead = this.slipOn ? this.slip : this.mark
        this.marking = false
        this.resetGrains()
        break
      case 'returnSlip':
        this.playhead = this.slip
        this.resetGrains()
        break
      default:
        break
    }
  }

  resetGrains() {
    for (let i = 0; i < this.grains.length; i++) this.grains[i].age = 1e9
    this.hopLeft = 0
  }

  clamp(sample) {
    if (!this.n) return 0
    return Math.max(0, Math.min(this.n - 2, sample))
  }

  wrapPos(pos) {
    const len = this.loopB - this.loopA
    if (!this.loopOn || len < 16) return this.clamp(pos)
    let next = pos
    let guard = 0
    while (next >= this.loopB && guard < 12) {
      next -= len
      guard++
    }
    while (next < this.loopA && guard < 24) {
      next += len
      guard++
    }
    return next
  }

  advance(amount) {
    this.playhead += amount
    if (this.loopOn) {
      this.playhead = this.wrapPos(this.playhead)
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
      if (!this.scratching) this.vel = 0
    }
  }

  read(buf, pos) {
    if (!buf || !buf.length) return 0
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

  granular() {
    const synthHop = 1024
    if (this.hopLeft <= 0) {
      const grain = this.grains[this.grainIndex & 3]
      grain.read = this.playhead
      grain.age = 0
      this.grainIndex++
      this.hopLeft = synthHop
    }
    this.hopLeft--
    this.advance(this.tempo)
    let sL = 0
    let sR = 0
    let weight = 0
    const size = this.grainSize
    for (let i = 0; i < 4; i++) {
      const grain = this.grains[i]
      if (grain.age < size) {
        const phase = grain.age / size
        const win = 0.5 * (1 - Math.cos(2 * Math.PI * phase))
        const pos = this.loopOn ? this.wrapPos(grain.read + grain.age) : grain.read + grain.age
        sL += this.read(this.L, pos) * win
        sR += this.read(this.R, pos) * win
        weight += win
        grain.age++
      }
    }
    if (weight > 1e-5) {
      sL /= weight
      sR /= weight
    }
    return [sL, sR]
  }

  process(_inputs, outputs) {
    const outL = outputs[0][0]
    const outR = outputs[0][1] || outL
    const frames = outL.length
    if (!this.L || !this.n) {
      outL.fill(0)
      if (outputs[0][1]) outR.fill(0)
      return true
    }

    const useGrain =
      this.keylock &&
      this.playing &&
      !this.scratching &&
      !this.braking &&
      Math.abs(this.bend) < 0.001 &&
      Math.abs(this.tempo - 1) > 0.008

    for (let i = 0; i < frames; i++) {
      if (this.playing) {
        const slipRate = this.tempo * (1 + (this.scratching ? 0 : this.bend))
        this.slip += slipRate
        if (this.slip > this.n - 2) this.slip = this.n - 2
        if (this.marking && !this.slipOn) {
          this.mark += this.tempo
          if (this.mark > this.n - 2) this.mark = this.n - 2
        }
      }

      let sL = 0
      let sR = 0
      if (useGrain) {
        const pair = this.granular()
        sL = pair[0]
        sR = pair[1]
      } else {
        if (this.braking) {
          this.vel *= Math.exp(-3.4 / sampleRate)
          if (Math.abs(this.vel) < 0.02) {
            this.vel = 0
            this.braking = false
            this.playing = false
            this.hitEnd = true
          }
        } else if (this.scratching) {
          this.vel += (this.scratchRate - this.vel) * 0.45
        } else if (this.playing) {
          const target = this.tempo * (1 + this.bend) * (this.reverse ? -1 : 1)
          this.vel += (target - this.vel) * 0.08
        } else if (this.coast) {
          this.vel *= Math.exp(-2.1 / sampleRate)
          if (Math.abs(this.vel) < 0.02) {
            this.vel = 0
            this.coast = false
          }
        } else {
          this.vel += (0 - this.vel) * 0.25
        }
        sL = this.read(this.L, this.playhead)
        sR = this.read(this.R, this.playhead)
        this.advance(this.vel)
      }

      const audible = this.playing || this.scratching || this.braking || Math.abs(this.vel) > 0.02
      if (audible) this.env = Math.min(1, this.env + 0.03)
      else this.env = Math.max(0, this.env - 0.08)
      outL[i] = sL * this.env
      if (outputs[0][1]) outR[i] = sR * this.env
    }

    this.block++
    if ((this.block & 7) === 0) {
      this.port.postMessage({
        type: 'pos',
        playhead: this.playhead / sampleRate,
        slip: this.slip / sampleRate,
        playing: this.playing,
        braking: this.braking,
      })
    }
    if (this.hitEnd) {
      this.port.postMessage({ type: 'stopped' })
      this.hitEnd = false
    }
    return true
  }
}

registerProcessor('deck-processor', DeckProcessor)
