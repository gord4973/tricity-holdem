import { camelotFromKey } from './camelot'
import type { Analysis } from './types'

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

function downsample(left: Float32Array, right: Float32Array | null, sampleRate: number, targetRate: number) {
  const factor = Math.max(1, Math.round(sampleRate / targetRate))
  const rate = sampleRate / factor
  const n = Math.floor(left.length / factor)
  const mono = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const index = i * factor
    const l = left[index] || 0
    const r = right ? right[index] || 0 : l
    mono[i] = (l + r) * 0.5
  }
  return { mono, rate }
}

function detectBpm(mono: Float32Array, rate: number): { bpm: number; gridOffset: number; confidence: number } {
  const coeff = Math.exp((-2 * Math.PI * 200) / rate)
  const hop = 128
  const frames = Math.max(0, Math.floor((mono.length - hop) / hop))
  const onset = new Float32Array(frames)
  let low = 0
  let prevLow = 0
  let prevFull = 0
  for (let frame = 0; frame < frames; frame++) {
    let lowEnergy = 0
    let full = 0
    const start = frame * hop
    for (let i = 0; i < hop; i++) {
      const x = mono[start + i]
      low += (1 - coeff) * (x - low)
      lowEnergy += low * low
      full += x * x
    }
    onset[frame] = Math.max(0, full - prevFull) * 0.7 + Math.max(0, lowEnergy - prevLow) * 1.15
    prevLow = lowEnergy
    prevFull = full
  }

  let mean = 0
  for (let i = 0; i < frames; i++) mean += onset[i]
  mean /= frames || 1
  for (let i = 0; i < frames; i++) onset[i] = Math.max(0, onset[i] - mean * 0.65)

  const envRate = rate / hop
  const minBpm = 74
  const maxBpm = 182
  const minLag = Math.max(1, Math.floor((envRate * 60) / maxBpm))
  const maxLag = Math.min(frames - 2, Math.floor((envRate * 60) / minBpm))
  if (maxLag <= minLag) {
    return { bpm: 120, gridOffset: 0, confidence: 0 }
  }

  const used = Math.min(frames, Math.floor(envRate * 36))
  const ac = new Float32Array(maxLag + 2)
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0
    const end = used - lag
    for (let i = 0; i < end; i += 1) sum += onset[i] * onset[i + lag]
    ac[lag] = sum
  }

  let bestLag = minLag
  let bestScore = -Infinity
  let second = -Infinity
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * envRate) / lag
    let score = ac[lag]
    const lag2 = lag * 2
    const lag4 = lag * 4
    const half = lag >> 1
    if (lag2 <= maxLag) score += ac[lag2] * 0.62
    if (lag4 <= maxLag) score += ac[lag4] * 0.28
    if (half >= minLag) score += ac[half] * 0.38
    const x = (bpm - 126) / 58
    score *= Math.exp(-0.5 * x * x) * 0.22 + 0.78
    if (score > bestScore) {
      second = bestScore
      bestScore = score
      bestLag = lag
    } else if (score > second) {
      second = score
    }
  }

  const y1 = ac[Math.max(minLag, bestLag - 1)]
  const y2 = ac[bestLag]
  const y3 = ac[Math.min(maxLag, bestLag + 1)]
  const denom = y1 - 2 * y2 + y3
  let lag = bestLag
  if (Math.abs(denom) > 1e-6) lag = bestLag + (0.5 * (y1 - y3)) / denom
  let bpm = (60 * envRate) / lag

  const contrast = (candidate: number) => onBeatContrast(onset, envRate, candidate)
  const doubled = bpm * 2
  const halved = bpm / 2
  const baseContrast = contrast(bpm)
  if (doubled <= maxBpm && contrast(doubled) > baseContrast * 1.12) bpm = doubled
  else if (halved >= minBpm && contrast(halved) > baseContrast * 1.35 && baseContrast < 1.15) bpm = halved

  bpm = chooseTempo(onset, envRate, bpm)
  bpm = refineBpm(onset, envRate, bpm)
  const confidence = bestScore > 0 ? Math.max(0.15, Math.min(0.99, (bestScore - Math.max(0, second)) / bestScore + 0.35)) : 0.2
  const gridOffset = estimateGrid(onset, envRate, bpm)
  return { bpm: Math.round(bpm * 100) / 100, gridOffset, confidence }
}

function onBeatContrast(onset: Float32Array, envRate: number, bpm: number): number {
  const period = (envRate * 60) / bpm
  if (period < 2) return 0
  const window = Math.max(1, Math.round(period * 0.1))
  let on = 0
  let off = 0
  for (let t = period; t + period < onset.length; t += period) {
    on += windowEnergy(onset, Math.round(t), window)
    off += windowEnergy(onset, Math.round(t + period * 0.5), window)
  }
  return on / (off + 1e-9)
}

function windowEnergy(onset: Float32Array, center: number, window: number): number {
  let sum = 0
  for (let k = -window; k <= window; k++) sum += onset[center + k] || 0
  return sum
}

function combScore(onset: Float32Array, envRate: number, bpm: number): number {
  const period = (envRate * 60) / bpm
  const limit = Math.min(onset.length, Math.floor(envRate * 28))
  let score = 0
  for (let k = 1; k <= 8; k++) {
    const lag = Math.round(period * k)
    if (lag >= limit - 1) break
    let acc = 0
    for (let i = 0; i < limit - lag; i += 2) acc += onset[i] * onset[i + lag]
    score += acc / k
  }
  return score
}

function chooseTempo(onset: Float32Array, envRate: number, initial: number): number {
  const base = combScore(onset, envRate, initial)
  let best = initial
  let bestScore = base
  for (const factor of [2, 0.5, 1.5, 2 / 3]) {
    const bpm = initial * factor
    if (bpm < 74 || bpm > 182) continue
    const contrast = onBeatContrast(onset, envRate, bpm)
    const score = combScore(onset, envRate, bpm) * (0.82 + Math.min(contrast, 3) * 0.08)
    if (score > bestScore * 1.08) {
      bestScore = score
      best = bpm
    }
  }
  return best
}

function refineBpm(onset: Float32Array, envRate: number, bpm0: number): number {
  let best = bpm0
  let bestScore = -Infinity
  const limit = Math.min(onset.length, Math.floor(envRate * 32))
  for (let bpm = bpm0 - 1.4; bpm <= bpm0 + 1.4; bpm += 0.05) {
    const period = (envRate * 60) / bpm
    let score = 0
    for (let k = 1; k <= 12; k++) {
      const lag = Math.round(period * k)
      if (lag >= limit - 1) break
      let acc = 0
      for (let i = 0; i < limit - lag; i += 2) acc += onset[i] * onset[i + lag]
      score += acc / k
    }
    if (score > bestScore) {
      bestScore = score
      best = bpm
    }
  }
  return best
}

function estimateGrid(onset: Float32Array, envRate: number, bpm: number): number {
  const bins = 36
  const hist = new Float32Array(bins)
  const frameSec = 1 / envRate
  for (let i = 0; i < onset.length; i++) {
    const phase = (i * frameSec * bpm) / 60
    const bin = Math.floor((phase - Math.floor(phase)) * bins) % bins
    hist[bin] += onset[i]
  }
  let bestBin = 0
  let best = -1
  for (let i = 0; i < bins; i++) {
    if (hist[i] > best) {
      best = hist[i]
      bestBin = i
    }
  }
  const beat = 60 / bpm
  let offset = (bestBin / bins) * beat
  const barHist = new Float32Array(4)
  for (let i = 0; i < onset.length; i++) {
    const beats = (i * frameSec - offset) * (bpm / 60)
    const wrapped = ((beats % 4) + 4) % 4
    barHist[Math.floor(wrapped) % 4] += onset[i]
  }
  let downbeat = 0
  let downScore = -1
  for (let i = 0; i < 4; i++) {
    if (barHist[i] > downScore) {
      downScore = barHist[i]
      downbeat = i
    }
  }
  offset += downbeat * beat
  const bar = beat * 4
  offset = ((offset % bar) + bar) % bar
  return offset
}

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = re[i]
      re[i] = re[j]
      re[j] = tr
      const ti = im[i]
      im[i] = im[j]
      im[j] = ti
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wlenRe = Math.cos(ang)
    const wlenIm = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let wr = 1
      let wi = 0
      const half = len >> 1
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j]
        const uIm = im[i + j]
        const vRe = re[i + j + half] * wr - im[i + j + half] * wi
        const vIm = re[i + j + half] * wi + im[i + j + half] * wr
        re[i + j] = uRe + vRe
        im[i + j] = uIm + vIm
        re[i + j + half] = uRe - vRe
        im[i + j + half] = uIm - vIm
        const nextWr = wr * wlenRe - wi * wlenIm
        wi = wr * wlenIm + wi * wlenRe
        wr = nextWr
      }
    }
  }
}

function correlate(chroma: Float32Array, profile: number[], tonic: number): number {
  let meanC = 0
  let meanP = 0
  for (let i = 0; i < 12; i++) {
    meanC += chroma[(i + tonic) % 12]
    meanP += profile[i]
  }
  meanC /= 12
  meanP /= 12
  let num = 0
  let denC = 0
  let denP = 0
  for (let i = 0; i < 12; i++) {
    const c = chroma[(i + tonic) % 12] - meanC
    const p = profile[i] - meanP
    num += c * p
    denC += c * c
    denP += p * p
  }
  return num / Math.sqrt(denC * denP + 1e-12)
}

function highpass(mono: Float32Array, rate: number, freq: number): Float32Array {
  const out = new Float32Array(mono.length)
  const a = Math.exp((-2 * Math.PI * freq) / rate)
  let hp = 0
  let prev = 0
  for (let i = 0; i < mono.length; i++) {
    const x = mono[i]
    hp = a * (hp + x - prev)
    prev = x
    out[i] = hp
  }
  return out
}

function detectKey(mono: Float32Array, rate: number): { key: string; confidence: number } {
  const band = highpass(mono, rate, 240)
  const n = 2048
  const re = new Float32Array(n)
  const im = new Float32Array(n)
  const chroma = new Float32Array(12)
  const hop = Math.max(n, Math.floor(mono.length / 70))
  let frames = 0
  for (let start = 0; start + n < mono.length && frames < 64; start += hop) {
    for (let i = 0; i < n; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)))
      re[i] = band[start + i] * w
      im[i] = 0
    }
    fft(re, im)
    for (let k = 1; k < n / 2; k++) {
      const freq = (k * rate) / n
      if (freq < 130 || freq > 1500) continue
      const mag = Math.hypot(re[k], im[k])
      const midi = 69 + 12 * Math.log2(freq / 440)
      const pc = ((Math.round(midi) % 12) + 12) % 12
      chroma[pc] += mag
    }
    frames += 1
  }
  let best = -Infinity
  let bestPc = 0
  let bestMode: 'major' | 'minor' = 'minor'
  let runner = -Infinity
  for (let pc = 0; pc < 12; pc++) {
    const minor = correlate(chroma, MINOR_PROFILE, pc)
    const major = correlate(chroma, MAJOR_PROFILE, pc)
    if (minor > best) {
      runner = best
      best = minor
      bestPc = pc
      bestMode = 'minor'
    } else if (minor > runner) runner = minor
    if (major > best) {
      runner = best
      best = major
      bestPc = pc
      bestMode = 'major'
    } else if (major > runner) runner = major
  }
  const confidence = best > 0 ? Math.max(0.2, Math.min(0.99, (best - runner) / (Math.abs(best) + 0.15) + 0.45)) : 0.2
  return { key: camelotFromKey(bestPc, bestMode), confidence }
}

export async function analyzeTrack(
  left: Float32Array,
  right: Float32Array | null,
  sampleRate: number,
): Promise<Analysis> {
  const { mono, rate } = downsample(left, right, sampleRate, 11025)
  const bpm = detectBpm(mono, rate)
  await new Promise((resolve) => setTimeout(resolve, 0))
  const key = detectKey(mono, rate)
  const confidence = Math.min(bpm.confidence, key.confidence)
  return {
    bpm: bpm.bpm,
    gridOffset: bpm.gridOffset,
    key: key.key,
    confidence,
  }
}

export function analyzeTrackSync(left: Float32Array, right: Float32Array | null, sampleRate: number): Analysis {
  const { mono, rate } = downsample(left, right, sampleRate, 11025)
  const bpm = detectBpm(mono, rate)
  const key = detectKey(mono, rate)
  return {
    bpm: bpm.bpm,
    gridOffset: bpm.gridOffset,
    key: key.key,
    confidence: Math.min(bpm.confidence, key.confidence),
  }
}
