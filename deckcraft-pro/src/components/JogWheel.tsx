import { useEffect, useRef } from 'react'
import type { DeckId } from '../audio/types'
import { engine } from '../studio'

export function JogWheel({ id }: { id: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<{
    pointer: number
    mode: 'scratch' | 'bend'
    angle: number
    time: number
    bend: number
  } | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let raf = 0
    let lastW = 0
    let lastH = 0
    const draw = () => {
      const slot = canvas.parentElement
      const side = Math.max(48, Math.floor(Math.min(slot?.clientWidth || 0, slot?.clientHeight || 0)))
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, Math.floor(side * dpr))
      const h = w
      if (w !== lastW || h !== lastH) {
        canvas.width = w
        canvas.height = h
        lastW = w
        lastH = h
      }
      canvas.style.width = `${side}px`
      canvas.style.height = `${side}px`
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        raf = requestAnimationFrame(draw)
        return
      }
      const deck = engine.decks[id]
      const accent = id === 'A' ? '#00e5ff' : '#ff6b35'
      const accent2 = id === 'B' ? '#ff2e93' : '#7af6ff'
      const size = Math.min(w, h)
      const cx = w / 2
      const cy = h / 2
      const radius = size * 0.48
      ctx.clearRect(0, 0, w, h)

      const rim = ctx.createRadialGradient(cx, cy, radius * 0.78, cx, cy, radius)
      rim.addColorStop(0, '#1a2030')
      rim.addColorStop(0.55, '#2a3348')
      rim.addColorStop(1, accent)
      ctx.beginPath()
      ctx.arc(cx, cy, radius, 0, Math.PI * 2)
      ctx.fillStyle = rim
      ctx.fill()

      ctx.beginPath()
      ctx.arc(cx, cy, radius * 0.8, 0, Math.PI * 2)
      ctx.fillStyle = '#07080c'
      ctx.fill()

      const spin = (deck.playhead / 1.8) * Math.PI * 2
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(spin)
      ctx.strokeStyle = 'rgba(255,255,255,0.14)'
      ctx.lineWidth = Math.max(1, dpr)
      for (let i = 1; i <= 7; i++) {
        ctx.beginPath()
        ctx.arc(0, 0, radius * (0.22 + i * 0.075), 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.strokeStyle = accent
      ctx.lineWidth = Math.max(2, dpr * 1.4)
      ctx.beginPath()
      ctx.moveTo(radius * 0.22, 0)
      ctx.lineTo(radius * 0.76, 0)
      ctx.stroke()
      ctx.restore()

      ctx.beginPath()
      ctx.arc(cx, cy, radius * 0.28, 0, Math.PI * 2)
      const label = ctx.createRadialGradient(cx - radius * 0.08, cy - radius * 0.1, 4, cx, cy, radius * 0.28)
      label.addColorStop(0, id === 'A' ? '#12343d' : '#3a1a28')
      label.addColorStop(1, '#10141c')
      ctx.fillStyle = label
      ctx.fill()
      ctx.lineWidth = Math.max(2, dpr)
      ctx.strokeStyle = accent2
      ctx.stroke()

      ctx.fillStyle = '#f4f7fb'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `700 ${Math.floor(radius * 0.16)}px Outfit, sans-serif`
      ctx.fillText(id, cx, cy - radius * 0.05)
      ctx.fillStyle = 'rgba(244,247,251,0.72)'
      ctx.font = `500 ${Math.floor(radius * 0.075)}px Outfit, sans-serif`
      const title = deck.loaded ? deck.title : 'Empty'
      ctx.fillText(title.length > 16 ? `${title.slice(0, 15)}…` : title, cx, cy + radius * 0.1)

      ctx.beginPath()
      ctx.arc(cx, cy - radius * 0.9, Math.max(3, dpr * 2.2), 0, Math.PI * 2)
      ctx.fillStyle = deck.playing ? accent : '#8b93a7'
      ctx.fill()

      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [id])

  function local(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left - rect.width / 2
    const y = event.clientY - rect.top - rect.height / 2
    return { angle: Math.atan2(y, x), radius: Math.hypot(x, y), limit: Math.min(rect.width, rect.height) / 2 }
  }

  function pointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = local(event)
    const mode = point.radius > point.limit * 0.78 ? 'bend' : 'scratch'
    gesture.current = { pointer: event.pointerId, mode, angle: point.angle, time: performance.now(), bend: 0 }
    if (mode === 'scratch') engine.scratch(id, 0)
  }

  function pointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return
    const point = local(event)
    let delta = point.angle - active.angle
    if (delta > Math.PI) delta -= Math.PI * 2
    if (delta < -Math.PI) delta += Math.PI * 2
    const now = performance.now()
    const dt = Math.max(0.008, (now - active.time) / 1000)
    active.angle = point.angle
    active.time = now
    if (active.mode === 'bend') {
      active.bend = Math.max(-0.12, Math.min(0.12, active.bend + delta / 1.5))
      engine.bend(id, active.bend)
    } else {
      const rate = (delta / dt / (Math.PI * 2)) * 2.4
      engine.scratch(id, Math.max(-14, Math.min(14, rate)))
    }
  }

  function pointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return
    gesture.current = null
    if (active.mode === 'bend') engine.endBend(id)
    else engine.endScratch(id)
  }

  return (
    <canvas
      ref={ref}
      className="jog touch"
      data-testid={`jog-${id.toLowerCase()}`}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerUp}
      onPointerCancel={pointerUp}
      onContextMenu={(event) => event.preventDefault()}
    />
  )
}
