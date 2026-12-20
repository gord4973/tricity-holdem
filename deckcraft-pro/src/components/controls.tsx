import { useEffect, useRef } from 'react'
import type { MeterLevels } from '../meters'
import { subscribeMeters } from '../meters'

export function useWheel(ref: React.RefObject<HTMLElement | null>, onStep: (direction: number) => void) {
  const stepRef = useRef(onStep)
  stepRef.current = onStep
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const direction = event.deltaY === 0 ? (event.deltaX < 0 ? 1 : -1) : event.deltaY < 0 ? 1 : -1
      stepRef.current(direction)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [ref])
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

type KnobProps = {
  value: number
  min?: number
  max?: number
  onChange: (value: number) => void
  onReset?: () => void
  label: string
  caption?: string
  accent?: string
}

export function Knob({ value, min = 0, max = 1, onChange, onReset, label, caption, accent }: KnobProps) {
  const drag = useRef<{ y: number; value: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const lastTap = useRef(0)
  const span = max - min || 1
  const norm = clamp((value - min) / span, 0, 1)
  const angle = -140 + norm * 280
  useWheel(root, (direction) => onChange(clamp(value + direction * (span / 48), min, max)))

  function pointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const now = performance.now()
    if (now - lastTap.current < 280 && onReset) {
      lastTap.current = 0
      drag.current = null
      onReset()
      return
    }
    lastTap.current = now
    drag.current = { y: event.clientY, value }
  }

  function pointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const active = drag.current
    if (!active) return
    const next = active.value + ((active.y - event.clientY) / 118) * span
    onChange(clamp(next, min, max))
  }

  function pointerUp() {
    drag.current = null
  }

  return (
    <div className="knob-wrap">
      <div
        ref={root}
        className="knob touch"
        title="Scroll to adjust. Double-click to reset."
        style={{ '--accent': accent || 'var(--accent)' } as React.CSSProperties}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
      >
        <span className="knob-dial" style={{ transform: `rotate(${angle}deg)` }}>
          <i />
        </span>
      </div>
      {caption ? <em>{caption}</em> : null}
      <b>{label}</b>
    </div>
  )
}

type FaderProps = {
  value: number
  min?: number
  max?: number
  onChange: (value: number) => void
  onReset?: () => void
  vertical?: boolean
  label?: string
  accent?: string
  testId?: string
  showCenter?: boolean
}

export function Fader({
  value,
  min = 0,
  max = 1,
  onChange,
  onReset,
  vertical = false,
  label,
  accent,
  testId,
  showCenter = false,
}: FaderProps) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef(false)
  const lastTap = useRef(0)
  const span = max - min || 1
  const norm = clamp((value - min) / span, 0, 1)
  useWheel(ref, (direction) => onChange(clamp(value + direction * (span / (vertical ? 48 : 36)), min, max)))

  function read(event: React.PointerEvent | PointerEvent) {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return value
    const ratio = vertical ? 1 - (event.clientY - rect.top) / rect.height : (event.clientX - rect.left) / rect.width
    return clamp(min + clamp(ratio, 0, 1) * span, min, max)
  }

  function pointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const now = performance.now()
    if (now - lastTap.current < 280 && onReset) {
      lastTap.current = 0
      drag.current = false
      onReset()
      return
    }
    lastTap.current = now
    drag.current = true
    onChange(read(event))
  }

  function pointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    onChange(read(event))
  }

  function pointerUp() {
    drag.current = false
  }

  return (
    <div className={`fader-wrap ${vertical ? 'is-vert' : 'is-horiz'}`}>
      {label ? <b>{label}</b> : null}
      <div
        ref={ref}
        className={`fader touch ${vertical ? 'vert' : 'horiz'}`}
        title="Scroll to adjust. Double-click to reset."
        data-testid={testId}
        style={{ '--accent': accent || 'var(--accent)' } as React.CSSProperties}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={pointerUp}
        role="slider"
        aria-label={label || 'Fader'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(value.toFixed(3))}
      >
        <div className="fader-track">
          {showCenter ? <i className="fader-center" /> : null}
          <div className="fader-fill" style={vertical ? { height: `${norm * 100}%` } : { width: `${norm * 100}%` }} />
          <div
            className="fader-cap"
            style={vertical ? { bottom: `calc(${norm * 100}% - 8px)` } : { left: `calc(${norm * 100}% - 8px)` }}
          />
        </div>
      </div>
    </div>
  )
}

const ZONES = ['hot', 'hot', 'warn', 'warn', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']

export function Vu({ source, testId }: { source: keyof MeterLevels; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    return subscribeMeters((levels) => {
      const root = ref.current
      if (!root) return
      const lit = Math.round(levels[source] * 12)
      const cells = root.children
      for (let i = 0; i < cells.length; i++) {
        const fromBottom = 11 - i
        ;(cells[i] as HTMLElement).dataset.on = fromBottom < lit ? '1' : '0'
      }
    })
  }, [source])
  return (
    <div className="vu" ref={ref} data-testid={testId} aria-hidden>
      {ZONES.map((zone, index) => (
        <i key={index} data-zone={zone} />
      ))}
    </div>
  )
}
