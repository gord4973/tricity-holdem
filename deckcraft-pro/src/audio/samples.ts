export type SampleSpec = {
  id: string
  name: string
  bpm: number
  loop: boolean
  left: Float32Array
  right: Float32Array
}

function noise(n: number, seed: number) {
  const out = new Float32Array(n)
  let a = seed >>> 0
  for (let i = 0; i < n; i++) {
    a = (Math.imul(1664525, a) + 1013904223) >>> 0
    out[i] = (a / 4294967296) * 2 - 1
  }
  return out
}

function envSample(sr: number, dur: number, fn: (t: number, i: number) => number) {
  const n = Math.max(1, Math.floor(sr * dur))
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const s = fn(t, i)
    left[i] = s
    right[i] = s * 0.96
  }
  return { left, right }
}

export function renderFactorySamples(sampleRate: number): SampleSpec[] {
  const air = envSample(sampleRate, 0.55, (t) => {
    const e = Math.exp(-t * 3.2)
    const chord =
      Math.sin(2 * Math.PI * 523 * t) +
      Math.sin(2 * Math.PI * 659 * t) * 0.8 +
      Math.sin(2 * Math.PI * 784 * t) * 0.7 +
      Math.sin(2 * Math.PI * 1046 * t) * 0.45
    return Math.tanh(chord * 0.45) * e * 0.8
  })

  const riserN = Math.floor(sampleRate * 1.8)
  const riserSrc = noise(riserN, 11)
  const riser = envSample(sampleRate, 1.8, (t, i) => {
    const cutoff = 200 + Math.pow(t / 1.8, 2) * 8000
    return riserSrc[i] * Math.min(1, cutoff / 4000) * (0.15 + t * 0.45) * (t > 1.65 ? (1.8 - t) / 0.15 : 1)
  })

  const drop = envSample(sampleRate, 0.9, (t) => {
    const f = 40 + 120 * Math.exp(-t * 6)
    const phase = 40 * t + (120 / 6) * (1 - Math.exp(-6 * t))
    return Math.sin(2 * Math.PI * phase) * Math.exp(-t * 1.6) * 0.9 + Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t * 4) * 0.15
  })

  const roll = envSample(sampleRate, 0.85, (t) => {
    const rate = 8 + t * 28
    const pulse = Math.pow(Math.max(0, Math.sin(Math.PI * rate * t)), 8)
    return pulse * (0.4 + t) * Math.exp(-Math.max(0, t - 0.7) * 18) * 0.7
  })

  const clapSrc = noise(Math.floor(sampleRate * 0.28), 42)
  const clap = envSample(sampleRate, 0.28, (t, i) => {
    const bursts = t < 0.012 ? 1 : t < 0.03 ? 0.7 : t < 0.05 ? 0.85 : 0
    const body = Math.exp(-t * 16)
    return clapSrc[i] * (bursts + body * 0.55) * 0.8
  })

  const vocal = envSample(sampleRate, 0.62, (t) => {
    const notes = [440, 554, 659, 880]
    const step = Math.min(notes.length - 1, Math.floor(t / 0.14))
    const f = notes[step]
    const local = t - step * 0.14
    const e = Math.sin(Math.min(1, local / 0.02) * Math.PI * 0.5) * Math.exp(-local * 8)
    const formant = Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 2.02 * t) * 0.35
    return formant * e * 0.45
  })

  const scratchSrc = noise(Math.floor(sampleRate * 0.4), 77)
  const scratch = envSample(sampleRate, 0.4, (t, i) => {
    const gate = Math.sin(2 * Math.PI * (6 + t * 14) * t)
    return scratchSrc[i] * gate * Math.exp(-t * 2.2) * 0.55
  })

  const laser = envSample(sampleRate, 0.36, (t) => {
    const f = 1800 * Math.exp(-t * 10) + 180
    const phase = (1800 / 10) * (1 - Math.exp(-10 * t)) + 180 * t
    return Math.sin(2 * Math.PI * phase) * Math.exp(-t * 3.5) * 0.55 + Math.sin(2 * Math.PI * f * 2 * t) * Math.exp(-t * 8) * 0.12
  })

  return [
    { id: 'airhorn', name: 'Airhorn', bpm: 0, loop: false, ...air },
    { id: 'riser', name: 'Uplifter Riser', bpm: 0, loop: false, ...riser },
    { id: 'drop', name: 'Sub Drop', bpm: 0, loop: false, ...drop },
    { id: 'roll', name: 'Snare Roll', bpm: 0, loop: false, ...roll },
    { id: 'clap', name: 'Club Clap', bpm: 0, loop: false, ...clap },
    { id: 'vocal', name: 'Vocal Chop', bpm: 0, loop: false, ...vocal },
    { id: 'scratch', name: 'Scratch Stab', bpm: 0, loop: false, ...scratch },
    { id: 'laser', name: 'Laser Zap', bpm: 0, loop: false, ...laser },
  ]
}
