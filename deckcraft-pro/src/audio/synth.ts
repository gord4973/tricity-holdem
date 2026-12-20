export type SongStyle = 'house' | 'tech' | 'hiphop' | 'dnb' | 'disco' | 'deep'

export type ChordQuality = 'min' | 'maj' | 'min7' | 'maj7' | '7'

export type Song = {
  id: string
  title: string
  artist: string
  album: string
  bpm: number
  key: string
  root: number
  bars: number
  swing: number
  style: SongStyle
  chords: { semi: number; quality: ChordQuality }[]
  hue: number
}

export const SONGS: Song[] = [
  {
    id: 'midnight-pulse',
    title: 'Midnight Pulse',
    artist: 'Lumen Arcade',
    album: 'After Hours',
    bpm: 124,
    key: '8A',
    root: 9,
    bars: 24,
    swing: 0,
    style: 'house',
    chords: [
      { semi: 0, quality: 'min7' },
      { semi: 0, quality: 'min' },
      { semi: 5, quality: 'min' },
      { semi: 7, quality: 'min' },
    ],
    hue: 188,
  },
  {
    id: 'neon-warehouse',
    title: 'Neon Warehouse',
    artist: 'North Grid',
    album: 'Concrete Hymns',
    bpm: 128,
    key: '9A',
    root: 4,
    bars: 24,
    swing: 0,
    style: 'tech',
    chords: [
      { semi: 0, quality: 'min' },
      { semi: 0, quality: 'min' },
      { semi: 5, quality: 'min' },
      { semi: 7, quality: 'min' },
    ],
    hue: 162,
  },
  {
    id: 'golden-era-bounce',
    title: 'Golden Era Bounce',
    artist: 'Vinyl Saints',
    album: 'Tape Dust',
    bpm: 92,
    key: '4A',
    root: 5,
    bars: 16,
    swing: 0.34,
    style: 'hiphop',
    chords: [
      { semi: 0, quality: 'min7' },
      { semi: 0, quality: 'min' },
      { semi: 5, quality: 'min7' },
      { semi: 0, quality: 'min7' },
    ],
    hue: 28,
  },
  {
    id: 'velocity-rush',
    title: 'Velocity Rush',
    artist: 'Relay Unit',
    album: 'Fracture',
    bpm: 174,
    key: '11A',
    root: 6,
    bars: 32,
    swing: 0,
    style: 'dnb',
    chords: [
      { semi: 0, quality: 'min' },
      { semi: 0, quality: 'min' },
      { semi: 7, quality: 'min' },
      { semi: 5, quality: 'min' },
    ],
    hue: 268,
  },
  {
    id: 'velvet-mirage',
    title: 'Velvet Mirage',
    artist: 'Mira Sol',
    album: 'Mirrorball',
    bpm: 118,
    key: '8B',
    root: 0,
    bars: 24,
    swing: 0.12,
    style: 'disco',
    chords: [
      { semi: 0, quality: 'maj7' },
      { semi: 7, quality: 'maj' },
      { semi: 0, quality: 'maj7' },
      { semi: 5, quality: 'maj' },
    ],
    hue: 330,
  },
  {
    id: 'pacific-drift',
    title: 'Pacific Drift',
    artist: 'Coast Theory',
    album: 'Low Tide',
    bpm: 120,
    key: '7A',
    root: 2,
    bars: 24,
    swing: 0,
    style: 'deep',
    chords: [
      { semi: 0, quality: 'min7' },
      { semi: 0, quality: 'min7' },
      { semi: 5, quality: 'min7' },
      { semi: 7, quality: 'min' },
    ],
    hue: 205,
  },
]

export function songDuration(song: Song): number {
  return (song.bars * 4 * 60) / song.bpm
}

type Rng = () => number

function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SAW_SIZE = 2048
const SAW = new Float32Array(SAW_SIZE)
for (let i = 0; i < SAW_SIZE; i++) {
  let s = 0
  for (let h = 1; h <= 18; h++) s += Math.sin((2 * Math.PI * i * h) / SAW_SIZE) / h
  SAW[i] = s * 0.38
}

type Kit = {
  kick: Float32Array
  snare: Float32Array
  hat: Float32Array
  open: Float32Array
  clap: Float32Array
  shaker: Float32Array
  crash: Float32Array
  rim: Float32Array
}

function makeKick(sr: number, style: SongStyle): Float32Array {
  const dur = style === 'tech' ? 0.18 : style === 'deep' ? 0.5 : style === 'hiphop' ? 0.38 : style === 'dnb' ? 0.16 : 0.3
  const n = Math.floor(sr * dur)
  const out = new Float32Array(n)
  let phase = 0
  const startF = style === 'deep' ? 78 : style === 'tech' ? 170 : style === 'hiphop' ? 120 : style === 'dnb' ? 160 : 140
  const endF = style === 'deep' ? 40 : style === 'dnb' ? 52 : 46
  const decay = style === 'deep' ? 5.5 : style === 'hiphop' ? 7.5 : style === 'tech' ? 16 : 11
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const f = endF + (startF - endF) * Math.exp(-t * (style === 'tech' ? 48 : 24))
    phase += f / sr
    const body = Math.sin(2 * Math.PI * phase)
    const env = Math.exp(-t * decay)
    const click = Math.sin(2 * Math.PI * 1850 * t) * Math.exp(-t * 260) * (style === 'tech' ? 0.55 : 0.28)
    out[i] = body * env * 0.98 + click
  }
  return out
}

function noiseBurst(sr: number, dur: number, color: number, decay: number, rng: Rng, bands = 1): Float32Array {
  const n = Math.floor(sr * dur)
  const out = new Float32Array(n)
  let hp = 0
  let prev = 0
  const a = Math.exp((-2 * Math.PI * color) / sr)
  for (let i = 0; i < n; i++) {
    const x = rng() * 2 - 1
    hp = a * (hp + x - prev)
    prev = x
    const t = i / sr
    let env = Math.exp(-t * decay)
    if (bands > 1) {
      const burst = Math.floor(t / 0.012)
      if (burst < bands) env *= 0.55 + 0.45 * (burst / bands)
    }
    out[i] = hp * env
  }
  return out
}

function makeKit(sr: number, style: SongStyle, rng: Rng): Kit {
  return {
    kick: makeKick(sr, style),
    snare: noiseBurst(sr, 0.22, 1800, 18, rng),
    hat: noiseBurst(sr, 0.045, 7000, 80, rng),
    open: noiseBurst(sr, style === 'disco' ? 0.18 : 0.12, 5200, 16, rng),
    clap: noiseBurst(sr, 0.18, 1400, 22, rng, 3),
    shaker: noiseBurst(sr, 0.04, 6000, 70, rng),
    crash: noiseBurst(sr, 1.15, 3200, 3.2, rng),
    rim: noiseBurst(sr, 0.05, 2400, 55, rng),
  }
}

type Energy = { kick: number; hat: number; bass: number; chord: number; perc: number; crash: boolean }

function energyFor(style: SongStyle, bar: number, bars: number): Energy {
  const intro = style === 'hiphop' ? 2 : 4
  const grooveEnd = Math.floor(bars * (style === 'dnb' ? 0.62 : 0.58))
  const breakEnd = Math.floor(bars * 0.75)
  if (bar < intro) {
    return {
      kick: bar >= intro - 1 ? 1 : style === 'hiphop' ? 0.7 : 0,
      hat: 0.72,
      bass: style === 'hiphop' || style === 'deep' ? 0.45 : 0.18,
      chord: style === 'tech' ? 0.55 : 0.72,
      perc: 0.3,
      crash: bar === 0 && style !== 'tech',
    }
  }
  if (bar < grooveEnd) {
      return { kick: 1, hat: 1, bass: 1, chord: style === 'tech' ? 0.8 : 0.88, perc: 1, crash: bar === intro }
  }
  if (bar < breakEnd) {
    return {
      kick: style === 'hiphop' ? 0.35 : 0,
      hat: 0.42,
      bass: style === 'deep' ? 0.55 : 0.22,
      chord: 1,
      perc: 0.25,
      crash: false,
    }
  }
  return { kick: 1, hat: 1, bass: 1, chord: 0.92, perc: 1, crash: bar === breakEnd }
}

function sixteenthTime(bar: number, step: number, bpm: number, swing: number): number {
  const beat = 60 / bpm
  const sixteenth = beat / 4
  let time = (bar * 4 + step / 4) * beat
  if (swing && step % 4 === 2) time += sixteenth * swing
  return time
}

function mixSample(
  outL: Float32Array,
  outR: Float32Array,
  sample: Float32Array,
  start: number,
  gain: number,
  pan = 0,
) {
  if (gain <= 0) return
  const s0 = Math.floor(start)
  if (s0 >= outL.length || s0 + sample.length < 0) return
  const lG = Math.cos(((pan + 1) * Math.PI) / 4) * gain
  const rG = Math.sin(((pan + 1) * Math.PI) / 4) * gain
  for (let i = 0; i < sample.length; i++) {
    const index = s0 + i
    if (index < 0 || index >= outL.length) continue
    const s = sample[i]
    outL[index] += s * lG
    outR[index] += s * rG
  }
}

function addVoice(
  outL: Float32Array,
  outR: Float32Array,
  startSec: number,
  dur: number,
  freq: number,
  sr: number,
  gain: number,
  decay: number,
  pan: number,
  shape: 'sine' | 'saw',
  attack = 40,
) {
  if (freq < 20 || gain <= 0 || dur <= 0) return
  const start = Math.floor(startSec * sr)
  const len = Math.min(outL.length - start, Math.floor(dur * sr))
  if (len <= 8 || start >= outL.length) return
  const lG = Math.cos(((pan + 1) * Math.PI) / 4) * gain
  const rG = Math.sin(((pan + 1) * Math.PI) / 4) * gain
  let phase = 0
  const dPhase = freq / sr
  let lp = 0
  const cut = shape === 'saw' ? Math.exp((-2 * Math.PI * Math.min(1800, freq * 8)) / sr) : 0
  const from = Math.max(0, -start)
  for (let i = from; i < len; i++) {
    const t = i / sr
    const env = Math.exp(-t * decay) * (1 - Math.exp(-t * attack))
    let s = 0
    if (shape === 'sine') s = Math.sin(2 * Math.PI * phase)
    else {
      const idx = phase * SAW_SIZE
      const i0 = idx | 0
      const f = idx - i0
      const a = SAW[i0 % SAW_SIZE]
      const b = SAW[(i0 + 1) % SAW_SIZE]
      s = a + (b - a) * f
      lp += (1 - cut) * (s - lp)
      s = lp
    }
    const index = start + i
    outL[index] += s * env * lG
    outR[index] += s * env * rG
    phase += dPhase
    if (phase >= 1) phase -= 1
  }
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function chordMidis(rootPc: number, semi: number, quality: ChordQuality, octave: number): number[] {
  const base = (octave + 1) * 12 + ((rootPc + semi) % 12)
  const intervals =
    quality === 'min'
      ? [0, 3, 7]
      : quality === 'maj'
        ? [0, 4, 7]
        : quality === 'min7'
          ? [0, 3, 7, 10]
          : quality === 'maj7'
            ? [0, 4, 7, 11]
            : [0, 4, 7, 10]
  return intervals.map((interval) => base + interval)
}

function placeDrums(
  song: Song,
  bar: number,
  en: Energy,
  kit: Kit,
  outL: Float32Array,
  outR: Float32Array,
  sr: number,
  kicks: number[],
) {
  const { bpm, swing, style } = song
  const at = (step: number) => Math.floor(sixteenthTime(bar, step, bpm, swing) * sr)
  const hit = (sample: Float32Array, step: number, gain: number, pan = 0) => {
    mixSample(outL, outR, sample, at(step), gain, pan)
  }
  if (en.crash) mixSample(outL, outR, kit.crash, at(0), 0.28)

  if (style === 'house' || style === 'disco' || style === 'deep') {
    if (en.kick > 0.2) {
      for (const step of [0, 4, 8, 12]) {
        kicks.push(at(step))
        hit(kit.kick, step, 0.92 * en.kick)
      }
    }
    for (let step = 0; step < 16; step++) {
      const accent = step % 4 === 2 ? 0.22 : 0.1
      hit(kit.hat, step, accent * en.hat, step % 2 === 0 ? -0.25 : 0.25)
    }
    if (style === 'disco') {
      for (const step of [2, 6, 10, 14]) hit(kit.open, step, 0.34 * en.hat)
    } else {
      hit(kit.open, 6, (style === 'deep' ? 0.16 : 0.24) * en.hat, 0.2)
      hit(kit.open, 14, (style === 'deep' ? 0.16 : 0.24) * en.hat, -0.15)
    }
    if (en.kick > 0.45) {
      hit(style === 'deep' ? kit.clap : kit.clap, 4, 0.48 * en.perc)
      hit(kit.clap, 12, 0.48 * en.perc)
    }
    if (style === 'deep') {
      for (let step = 0; step < 16; step += 2) hit(kit.shaker, step, 0.08 * en.hat, 0.35)
    }
  } else if (style === 'tech') {
    if (en.kick > 0.2) {
      for (const step of [0, 4, 8, 12]) {
        kicks.push(at(step))
        hit(kit.kick, step, 0.9 * en.kick)
      }
    }
    for (const step of [2, 6, 10, 14]) hit(kit.hat, step, 0.2 * en.hat, step % 4 === 2 ? -0.3 : 0.3)
    for (let step = 1; step < 16; step += 2) hit(kit.shaker, step, 0.07 * en.perc, 0.4)
    hit(kit.rim, 3, 0.22 * en.perc, -0.2)
    hit(kit.rim, 11, 0.22 * en.perc, 0.25)
    if (en.kick > 0.5) {
      hit(kit.clap, 4, 0.32)
      hit(kit.clap, 12, 0.32)
    }
  } else if (style === 'hiphop') {
    for (const step of [0, 8]) {
      kicks.push(at(step))
      hit(kit.kick, step, step === 0 ? 0.98 : 0.84)
    }
    if (bar % 2 === 1) hit(kit.kick, 11, 0.36)
    hit(kit.snare, 4, 0.74 * en.perc)
    hit(kit.snare, 12, 0.7 * en.perc)
    hit(kit.clap, 4, 0.24 * en.perc)
    hit(kit.clap, 12, 0.22 * en.perc)
    for (let step = 0; step < 16; step += 2) {
      hit(kit.hat, step, (step % 4 === 0 ? 0.14 : 0.08) * en.hat, step % 4 === 0 ? -0.2 : 0.28)
    }
  } else {
    if (en.kick > 0.2) {
      kicks.push(at(0))
      hit(kit.kick, 0, 0.9 * en.kick)
      hit(kit.kick, 6, 0.42 * en.kick)
    }
    hit(kit.snare, 4, 0.7 * Math.max(en.perc, 0.55))
    hit(kit.snare, 12, 0.66 * Math.max(en.perc, 0.55))
    for (const step of [0, 4, 8, 12]) hit(kit.hat, step, 0.24 * en.hat)
    for (let step = 0; step < 16; step++) {
      if (step % 2 === 1) hit(kit.hat, step, 0.08 * en.hat, step % 4 === 1 ? -0.35 : 0.35)
    }
    if (bar % 8 === 7) mixSample(outL, outR, kit.crash, at(0), 0.16)
  }
}

function placeMusic(
  song: Song,
  bar: number,
  en: Energy,
  outL: Float32Array,
  outR: Float32Array,
  sr: number,
) {
  const { bpm, swing, style, root } = song
  const beat = 60 / bpm
  const chord = song.chords[bar % song.chords.length]
  const at = (step: number) => sixteenthTime(bar, step, bpm, swing)

  const bassMidi = (octave: number, semi: number) => (octave + 1) * 12 + ((root + semi) % 12)
  const bassHz = (octave: number, semi: number) => midiToHz(bassMidi(octave, semi))

  if (style === 'house') {
    for (const step of [2, 6, 10, 14]) {
      const semi = chord.semi + (step === 14 && bar % 2 === 1 ? 7 : 0)
      addVoice(outL, outR, at(step), beat * 0.42, bassHz(1, semi), sr, 0.34 * en.bass, 7, 0, 'saw', 80)
      addVoice(outL, outR, at(step), beat * 0.42, bassHz(0, semi), sr, 0.22 * en.bass, 5, 0, 'sine', 30)
    }
  } else if (style === 'tech') {
    const shape = [0, 3, 0, 7]
    shape.forEach((extra, index) => {
      const step = [2, 6, 10, 14][index]
      const semi = chord.semi + extra
      addVoice(outL, outR, at(step), beat * 0.34, bassHz(2, semi), sr, 0.26 * en.bass, 8, 0, 'sine', 70)
      addVoice(outL, outR, at(step), beat * 0.24, bassHz(3, semi), sr, 0.1 * en.bass, 11, 0, 'saw', 90)
    })
  } else if (style === 'hiphop') {
    const semi = bar % 4 === 2 ? chord.semi : 0
    addVoice(outL, outR, at(0), beat * 1.7, bassHz(1, semi), sr, 0.34 * en.bass, 1.5, 0, 'sine', 16)
    addVoice(outL, outR, at(0), beat * 1.5, bassHz(2, semi + 3), sr, 0.1 * en.bass, 2.2, 0, 'sine', 18)
    addVoice(outL, outR, at(10), beat * 1.15, bassHz(1, semi), sr, 0.26 * en.bass, 2, 0, 'sine', 16)
  } else if (style === 'dnb') {
    const semi = chord.semi
    addVoice(outL, outR, at(0), beat * 3.6, bassHz(1, semi) * 0.997, sr, 0.12 * en.bass, 0.5, -0.12, 'saw', 12)
    addVoice(outL, outR, at(0), beat * 3.6, bassHz(1, semi) * 1.006, sr, 0.12 * en.bass, 0.5, 0.12, 'saw', 12)
    addVoice(outL, outR, at(0), beat * 3.6, bassHz(1, semi), sr, 0.2 * en.bass, 0.65, 0, 'sine', 10)
    addVoice(outL, outR, at(0), beat * 3.2, bassHz(2, semi + 3), sr, 0.08 * en.bass, 0.9, 0, 'sine', 8)
  } else if (style === 'disco') {
    const pattern = [0, 0, 7, 0, 0, 12, 7, 0]
    pattern.forEach((semi, index) => {
      addVoice(outL, outR, at(index * 2), beat * 0.42, bassHz(2, chord.semi + semi), sr, 0.22 * en.bass, 8, 0, 'saw', 70)
      if (index % 2 === 0) {
        addVoice(outL, outR, at(index * 2), beat * 0.4, bassHz(1, chord.semi + semi), sr, 0.16 * en.bass, 6, 0, 'sine', 40)
      }
    })
  } else {
    addVoice(outL, outR, at(0), beat * 3.4, bassHz(1, chord.semi), sr, 0.3 * en.bass, 0.85, 0, 'sine', 8)
    addVoice(outL, outR, at(8), beat * 1.5, bassHz(1, chord.semi + 7), sr, 0.12 * en.bass, 2.5, 0, 'sine', 14)
  }

  const midis = chordMidis(root, chord.semi, chord.quality, style === 'deep' || style === 'hiphop' ? 3 : 4)
  const stab = (step: number, decay: number, gain: number, durBeats: number, attack = 30) => {
    midis.forEach((midi, index) => {
      const pan = index === 0 ? -0.45 : index === midis.length - 1 ? 0.5 : index % 2 ? 0.2 : -0.15
      addVoice(outL, outR, at(step), beat * durBeats, midiToHz(midi), sr, gain * en.chord, decay, pan, style === 'disco' ? 'saw' : 'sine', attack)
    })
  }

  if (style === 'house') {
    stab(0, 6.5, 0.075, 0.7)
    stab(8, 6.5, 0.06, 0.55)
    if (bar % 2 === 0) stab(10, 8, 0.04, 0.4)
  } else if (style === 'tech') {
    stab(0, 5.5, 0.09, 1.1, 24)
    stab(8, 6, 0.06, 0.7, 28)
  } else if (style === 'hiphop') {
    stab(0, 1.3, 0.07, 3.2, 6)
    if (bar % 2 === 1) stab(8, 1.6, 0.045, 1.8, 8)
  } else if (style === 'dnb') {
    if (bar % 4 === 0) stab(0, 2.2, 0.055, 2.4, 18)
    if (bar % 8 === 4) stab(8, 3, 0.04, 1.2, 20)
  } else if (style === 'disco') {
    const pattern = [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0]
    pattern.forEach((hit, step) => {
      if (!hit) return
      stab(step, 16, 0.045, 0.18, 90)
    })
  } else {
    if (bar % 2 === 0) stab(0, 0.55, 0.08, 7.5, 2.2)
  }
}

function buildDuck(duck: Float32Array, kicks: number[], sr: number) {
  duck.fill(1)
  const n = Math.floor(sr * 0.18)
  for (const start of kicks) {
    for (let i = 0; i < n; i++) {
      const index = start + i
      if (index < 0 || index >= duck.length) break
      const t = i / sr
      const dip = 1 - 0.72 * Math.exp(-t * 16)
      if (dip < duck[index]) duck[index] = dip
    }
  }
}

export async function renderSong(
  song: Song,
  sampleRate: number,
  cooperative = true,
): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }> {
  const total = Math.floor(songDuration(song) * sampleRate)
  const left = new Float32Array(total)
  const right = new Float32Array(total)
  const musicL = new Float32Array(total)
  const musicR = new Float32Array(total)
  const duck = new Float32Array(total)
  const rng = mulberry32(song.root * 1000 + Math.round(song.bpm * 10) + song.bars)
  const kit = makeKit(sampleRate, song.style, rng)
  const kicks: number[] = []

  for (let bar = 0; bar < song.bars; bar++) {
    const en = energyFor(song.style, bar, song.bars)
    placeDrums(song, bar, en, kit, left, right, sampleRate, kicks)
    placeMusic(song, bar, en, musicL, musicR, sampleRate)
    if (cooperative && bar % 2 === 1) await new Promise((resolve) => setTimeout(resolve, 0))
  }

  buildDuck(duck, kicks, sampleRate)
  for (let i = 0; i < total; i++) {
    const d = 0.5 + 0.5 * duck[i]
    left[i] += musicL[i] * d
    right[i] += musicR[i] * d
  }

  let peak = 0.0001
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  const gain = 0.9 / peak
  for (let i = 0; i < total; i++) {
    left[i] = Math.tanh(left[i] * gain * 1.25) * 0.92
    right[i] = Math.tanh(right[i] * gain * 1.25) * 0.92
  }
  return { left, right, sampleRate }
}
