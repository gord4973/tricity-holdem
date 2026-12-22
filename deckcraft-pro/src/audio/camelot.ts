export type HarmonicRelation = 'perfect' | 'smooth' | 'mood' | 'energy' | 'clash' | 'unknown'

const MAJOR = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B']
const MINOR = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A']

export function camelotFromKey(pitchClass: number, mode: 'major' | 'minor'): string {
  const pc = ((pitchClass % 12) + 12) % 12
  return mode === 'major' ? MAJOR[pc] : MINOR[pc]
}

export function parseCamelot(code: string): { number: number; letter: 'A' | 'B' } | null {
  const match = /^(\d{1,2})([ABab])$/.exec(code.trim())
  if (!match) return null
  const number = Number(match[1])
  if (number < 1 || number > 12) return null
  return { number, letter: match[2].toUpperCase() as 'A' | 'B' }
}

export function harmonicRelation(a: string, b: string): HarmonicRelation {
  const left = parseCamelot(a)
  const right = parseCamelot(b)
  if (!left || !right) return 'unknown'
  if (left.number === right.number && left.letter === right.letter) return 'perfect'
  if (left.number === right.number && left.letter !== right.letter) return 'mood'
  const diff = Math.min(Math.abs(left.number - right.number), 12 - Math.abs(left.number - right.number))
  if (diff === 1 && left.letter === right.letter) return 'smooth'
  if (diff === 1 && left.letter !== right.letter) return 'energy'
  return 'clash'
}

export function harmonicLabel(relation: HarmonicRelation): string {
  switch (relation) {
    case 'perfect':
      return 'Perfect match'
    case 'smooth':
      return 'Smooth blend'
    case 'mood':
      return 'Relative key'
    case 'energy':
      return 'Energy shift'
    case 'clash':
      return 'Key clash'
    default:
      return 'Key unknown'
  }
}

export function harmonicTone(relation: HarmonicRelation): 'good' | 'warn' | 'bad' | 'mute' {
  if (relation === 'perfect' || relation === 'smooth' || relation === 'mood') return 'good'
  if (relation === 'energy') return 'warn'
  if (relation === 'clash') return 'bad'
  return 'mute'
}

/** Move a desired BPM onto the octave that keeps playback between half and double speed. */
export function musicalTargetBpm(desired: number, original: number): number {
  if (!Number.isFinite(desired) || !Number.isFinite(original) || original <= 0) return desired
  let bpm = desired
  let rate = bpm / original
  let guard = 0
  while (rate > 2 && guard < 6) {
    bpm /= 2
    rate /= 2
    guard += 1
  }
  while (rate < 0.5 && guard < 8) {
    bpm *= 2
    rate *= 2
    guard += 1
  }
  return bpm
}

export function formatBeats(beats: number): string {
  if (beats === 0.75) return '3/4'
  if (beats === 1.5) return '3/2'
  if (beats >= 1) return Number.isInteger(beats) ? String(beats) : beats.toFixed(2)
  const denom = Math.round(1 / beats)
  return `1/${denom}`
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0'
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`
}

export function formatLoopPoint(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0'
  const m = Math.floor(seconds / 60)
  const s = seconds - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

export function formatLoopRange(inSec: number, outSec: number): string {
  return `${formatLoopPoint(inSec)} – ${formatLoopPoint(outSec)}`
}

export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function formatTrackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—'
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function bpmCompatible(trackBpm: number, deckBpm: number, tolerance = 0.06): boolean {
  if (!trackBpm || !deckBpm) return true
  for (const factor of [1, 2, 0.5]) {
    const target = deckBpm * factor
    if (Math.abs(trackBpm - target) / target <= tolerance) return true
  }
  return false
}
