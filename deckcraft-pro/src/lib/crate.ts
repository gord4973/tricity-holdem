export type CrateRef = {
  key: string
  kind: 'youtube' | 'track'
  refId: string
  title: string
  artist: string
  bpm: number | null
}

export type HistoryEntry = CrateRef & {
  playedAt: number
  seconds: number
}

const TAG_KEY = 'deckcraft-taglist'
const HISTORY_KEY = 'deckcraft-history'
const PLAYED_KEY = 'deckcraft-played'
const listeners = new Set<() => void>()
let revision = 0

export function crateRevision() {
  return revision
}

export function subscribeCrate(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function readTagList(): CrateRef[] {
  return readList(TAG_KEY)
}

export function toggleTag(track: CrateRef) {
  const list = readTagList()
  const next = list.some((item) => item.key === track.key)
    ? list.filter((item) => item.key !== track.key)
    : [...list, track].slice(-100)
  write(TAG_KEY, next)
  return next
}

export function clearTagList() {
  write(TAG_KEY, [])
}

export function readHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    const data = raw ? JSON.parse(raw) as unknown : []
    return Array.isArray(data) ? data.map(readHistoryEntry).filter((item): item is HistoryEntry => !!item) : []
  } catch {
    return []
  }
}

export function notePlayed(track: CrateRef, seconds: number) {
  if (seconds < 60) return
  const history = readHistory().filter((item) => !(item.key === track.key && sameDay(item.playedAt, Date.now())))
  history.unshift({ ...track, playedAt: Date.now(), seconds })
  write(HISTORY_KEY, history.slice(0, 400))
  const played = readPlayed()
  if (!played.includes(track.key)) write(PLAYED_KEY, [...played, track.key])
}

export function readPlayed(): string[] {
  try {
    const raw = localStorage.getItem(PLAYED_KEY)
    const data = raw ? JSON.parse(raw) as unknown : []
    return Array.isArray(data) ? data.map((item) => String(item)) : []
  } catch {
    return []
  }
}

export function isPlayed(key: string) {
  return readPlayed().includes(key)
}

export function resetPlayed() {
  write(PLAYED_KEY, [])
}

export function trackKey(kind: 'youtube' | 'track', refId: string) {
  return `${kind}:${refId}`
}

function readList(key: string): CrateRef[] {
  try {
    const raw = localStorage.getItem(key)
    const data = raw ? JSON.parse(raw) as unknown : []
    return Array.isArray(data) ? data.map(readRef).filter((item): item is CrateRef => !!item) : []
  } catch {
    return []
  }
}

function readRef(value: unknown): CrateRef | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const kind = row.kind === 'youtube' ? 'youtube' : row.kind === 'track' ? 'track' : null
  const refId = String(row.refId || '').trim()
  const title = String(row.title || '').trim()
  if (!kind || !refId || !title) return null
  return {
    key: String(row.key || `${kind}:${refId}`),
    kind,
    refId,
    title,
    artist: String(row.artist || 'Unknown Artist'),
    bpm: Number.isFinite(Number(row.bpm)) ? Number(row.bpm) : null,
  }
}

function readHistoryEntry(value: unknown): HistoryEntry | null {
  const ref = readRef(value)
  if (!ref || !value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  return { ...ref, playedAt: Number(row.playedAt) || Date.now(), seconds: Number(row.seconds) || 60 }
}

function sameDay(a: number, b: number) {
  const left = new Date(a)
  const right = new Date(b)
  return left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate()
}

function write(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value))
  revision++
  for (const listener of listeners) listener()
}
