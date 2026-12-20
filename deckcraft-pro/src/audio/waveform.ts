import type { Waveform } from './types'

export function buildWaveform(
  left: Float32Array,
  right: Float32Array | null,
  sampleRate: number,
  buckets = 1400,
): Waveform {
  const n = left.length
  const count = Math.max(1, Math.min(buckets, n))
  const size = Math.max(1, Math.floor(n / count))
  const low = new Float32Array(count)
  const mid = new Float32Array(count)
  const high = new Float32Array(count)
  const lowA = Math.exp((-2 * Math.PI * 180) / sampleRate)
  const highA = Math.exp((-2 * Math.PI * 4200) / sampleRate)
  let lp = 0
  let hp = 0
  let prev = 0
  for (let bucket = 0; bucket < count; bucket++) {
    const start = bucket * size
    const end = Math.min(n, start + size)
    let eL = 0
    let eM = 0
    let eH = 0
    for (let i = start; i < end; i++) {
      const r = right ? right[i] || 0 : left[i] || 0
      const x = ((left[i] || 0) + r) * 0.5
      lp += (1 - lowA) * (x - lp)
      hp = highA * (hp + x - prev)
      prev = x
      const m = x - lp - hp
      eL += lp * lp
      eM += m * m
      eH += hp * hp
    }
    const inv = 1 / Math.max(1, end - start)
    low[bucket] = Math.sqrt(eL * inv)
    mid[bucket] = Math.sqrt(eM * inv)
    high[bucket] = Math.sqrt(eH * inv)
  }
  let peak = 0.0001
  for (let i = 0; i < count; i++) peak = Math.max(peak, low[i], mid[i], high[i])
  const norm = 1 / peak
  for (let i = 0; i < count; i++) {
    low[i] *= norm
    mid[i] *= norm
    high[i] *= norm
  }
  return { low, mid, high, buckets: count }
}
