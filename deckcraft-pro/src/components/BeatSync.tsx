import { useEffect, useRef, useState } from 'react'
import type { DeckId } from '../audio/types'
import { engine } from '../studio'

function beatGlow(phase: number) {
  if (phase <= 0.07) return 1
  const t = (phase - 0.07) / 0.11
  if (t >= 1) return 0
  const remain = 1 - t
  return remain * remain
}

export function BeatSync({ id }: { id: DeckId }) {
  const lightRef = useRef<HTMLSpanElement>(null)
  const hitTimer = useRef(0)
  const [hit, setHit] = useState(false)
  const [hint, setHint] = useState('')
  const other: DeckId = id === 'A' ? 'B' : 'A'

  useEffect(() => {
    let frame = 0
    let lastPos = Number.NaN
    let lastMove = 0
    const tick = (now: number) => {
      const light = lightRef.current
      const deck = engine.decks[id]
      if (light) {
        const pos = engine.livePlayhead(id)
        if (!Number.isFinite(lastPos) || Math.abs(pos - lastPos) > 0.0008) {
          lastPos = pos
          lastMove = now
        }
        const moving = now - lastMove < 180
        const live = Boolean(deck.loaded && deck.playing && deck.originalBpm > 0 && moving)
        const glow = live ? beatGlow(engine.beatPhase(id)) : 0
        light.style.setProperty('--beat', glow.toFixed(3))
        light.dataset.live = live ? '1' : '0'
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [id])

  useEffect(() => () => window.clearTimeout(hitTimer.current), [])

  function pulse(nextHint: string) {
    window.clearTimeout(hitTimer.current)
    setHint(nextHint)
    hitTimer.current = window.setTimeout(() => {
      setHit(false)
      setHint('')
    }, nextHint ? 1800 : 420)
  }

  function onSync() {
    const ok = engine.syncPhase(id)
    if (!ok) {
      setHit(false)
      pulse('Load a song with BPM on both decks, then tap Phase.')
      return
    }
    setHit(true)
    pulse('')
  }

  return (
    <div className="beat-row">
      <span
        ref={lightRef}
        className="beat-light"
        data-testid={`beat-light-${id.toLowerCase()}`}
        data-help={`beat-light-${id.toLowerCase()}`}
        role="img"
        aria-label={`Deck ${id} beat light`}
        title={`Deck ${id} beat light`}
      />
      <button
        type="button"
        className={hit ? 'phase-sync is-hit' : 'phase-sync'}
        data-testid={`phase-sync-${id.toLowerCase()}`}
        data-help={`phase-sync-${id.toLowerCase()}`}
        title={hint || `Phase (Phase Sync) — line Deck ${id} up with Deck ${other} without changing tempo`}
        aria-label={`Phase (Phase Sync) Deck ${id}`}
        onClick={onSync}
      >
        Phase
      </button>
    </div>
  )
}
