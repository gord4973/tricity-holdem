export type ColorFxId = 'none' | 'space' | 'dubecho' | 'sweep' | 'noise' | 'crush' | 'filter'

export type DeckSettings = {
  needleLock: boolean
  autoCue: boolean
  loadLock: boolean
  timeRemaining: boolean
  colorFx: ColorFxId
  colorParam: number
  gateCue: boolean
  masterLocked: boolean
}

const KEY = 'deckcraft-settings'
const listeners = new Set<() => void>()
let revision = 0

const DEFAULTS: DeckSettings = {
  needleLock: true,
  autoCue: true,
  loadLock: true,
  timeRemaining: true,
  colorFx: 'none',
  colorParam: 0.5,
  gateCue: false,
  masterLocked: false,
}

let current = read()

export function settingsRevision() {
  return revision
}

export function subscribeSettings(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function readSettings(): DeckSettings {
  return current
}

export function updateSettings(patch: Partial<DeckSettings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  revision++
  for (const listener of listeners) listener()
  return current
}

export function exportSettings() {
  return JSON.stringify(current, null, 2)
}

export function importSettings(text: string) {
  const data = JSON.parse(text) as Partial<DeckSettings>
  updateSettings({
    needleLock: data.needleLock !== false,
    autoCue: data.autoCue !== false,
    loadLock: data.loadLock !== false,
    timeRemaining: data.timeRemaining !== false,
    colorFx: isColorFx(data.colorFx) ? data.colorFx : 'none',
    colorParam: clamp01(data.colorParam ?? 0.5),
    gateCue: !!data.gateCue,
    masterLocked: !!data.masterLocked,
  })
}

function read(): DeckSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULTS }
    const data = JSON.parse(raw) as Partial<DeckSettings>
    return {
      needleLock: data.needleLock !== false,
      autoCue: data.autoCue !== false,
      loadLock: data.loadLock !== false,
      timeRemaining: data.timeRemaining !== false,
      colorFx: isColorFx(data.colorFx) ? data.colorFx : 'none',
      colorParam: clamp01(data.colorParam ?? 0.5),
      gateCue: !!data.gateCue,
      masterLocked: !!data.masterLocked,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

function isColorFx(value: unknown): value is ColorFxId {
  return value === 'none' || value === 'space' || value === 'dubecho' || value === 'sweep' || value === 'noise' || value === 'crush' || value === 'filter'
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, Number(value) || 0))
}
