import { engine } from './studio'

export type MeterLevels = { a: number; b: number; l: number; r: number }

const subs = new Set<(levels: MeterLevels) => void>()
let raf = 0

function loop() {
  if (!subs.size) {
    raf = 0
    return
  }
  const levels = engine.readMeters()
  for (const sub of subs) sub(levels)
  raf = requestAnimationFrame(loop)
}

export function subscribeMeters(listener: (levels: MeterLevels) => void) {
  subs.add(listener)
  if (!raf) raf = requestAnimationFrame(loop)
  return () => {
    subs.delete(listener)
  }
}
