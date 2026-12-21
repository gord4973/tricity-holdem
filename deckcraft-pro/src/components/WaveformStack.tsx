import { useEffect, useRef, useState } from 'react'
import { formatTime } from '../audio/camelot'
import type { DeckId, Waveform } from '../audio/types'
import { PAD_COLORS } from '../audio/types'
import { engine } from '../studio'
import { useWheel } from './controls'

export function WaveformStack({ onOpenLibrary }: { onOpenLibrary?: (deck: DeckId) => void }) {
  const [zoom, setZoom] = useState(4)
  const zoomRef = useRef<HTMLInputElement>(null)
  useWheel(zoomRef, (direction) => setZoom((value) => Math.max(1, Math.min(8, value + direction))))
  return (
    <div className="wave-stack" data-testid="waveforms" data-help="waveforms">
        <div className="wave-tools" data-help="zoom">
        <span>Waveforms</span>
        <button type="button" onClick={() => setZoom((value) => Math.max(1, value - 1))} aria-label="Zoom out">
          −
        </button>
        <input
          ref={zoomRef}
          className="zoom"
          type="range"
          title="Scroll to zoom"
          min={1}
          max={8}
          step={1}
          value={zoom}
          aria-label="Waveform zoom"
          onChange={(event) => setZoom(Number(event.target.value))}
        />
        <button type="button" onClick={() => setZoom((value) => Math.min(8, value + 1))} aria-label="Zoom in">
          +
        </button>
        <em>{Math.round(64 / zoom)} beats</em>
        <button
          type="button"
          className={engine.needleLock ? 'on' : ''}
          data-testid="needle-lock"
          data-help="needle-lock"
          aria-pressed={engine.needleLock}
          onClick={() => engine.setNeedleLock(!engine.needleLock)}
        >
          {engine.needleLock ? 'Needle Lock' : 'Needle Free'}
        </button>
      </div>
      <div className="waves">
        <WaveCanvas id="A" zoom={zoom} overview={false} onOpenLibrary={onOpenLibrary} />
        <WaveCanvas id="B" zoom={zoom} overview={false} onOpenLibrary={onOpenLibrary} />
      </div>
      <PhaseMeter />
      <div className="overviews">
        <WaveCanvas id="A" zoom={1} overview onOpenLibrary={onOpenLibrary} />
        <WaveCanvas id="B" zoom={1} overview onOpenLibrary={onOpenLibrary} />
      </div>
    </div>
  )
}

function PhaseMeter() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let raf = 0
    const draw = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, Math.floor(rect.width * dpr))
      const h = Math.max(1, Math.floor(rect.height * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      const ctx = canvas.getContext('2d')
      if (ctx) paintPhase(ctx, w, h)
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])
  return <canvas ref={ref} className="phase-meter" data-testid="phase-meter" data-help="phase-meter" aria-label="Phase meter" />
}

function paintPhase(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#0c1018'
  ctx.fillRect(0, 0, w, h)
  const ticks = 16
  const error = engine.decks.A.loaded && engine.decks.B.loaded ? engine.phaseError('B', 'A') : 0
  const period = 60 / Math.max(1, engine.decks.A.effectiveBpm || 124)
  const shift = period > 0 ? error / period : 0
  const tone = Math.abs(error) < 0.018 ? '#3dff9a' : Math.abs(error) < 0.04 ? '#ffd23f' : '#ff3355'
  for (let row = 0; row < 2; row++) {
    const y = row === 0 ? h * 0.28 : h * 0.72
    ctx.fillStyle = row === 0 ? '#00e5ff' : '#ff2e93'
    for (let i = 0; i < ticks; i++) {
      const base = (i + 0.5) / ticks
      const x = ((base + (row === 1 ? shift : 0) + 1) % 1) * w
      ctx.fillRect(x - 1, y - h * 0.18, 2, h * 0.36)
    }
  }
  ctx.fillStyle = tone
  ctx.fillRect(w / 2 - 1, 0, 2, h)
}

function WaveCanvas({
  id,
  zoom,
  overview,
  onOpenLibrary,
}: {
  id: DeckId
  zoom: number
  overview: boolean
  onOpenLibrary?: (deck: DeckId) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const loadTap = useRef<{ pointer: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let raf = 0
    let lastW = 0
    let lastH = 0
    const draw = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.max(1, Math.floor(rect.width * dpr))
      const h = Math.max(1, Math.floor(rect.height * dpr))
      if (w !== lastW || h !== lastH) {
        canvas.width = w
        canvas.height = h
        lastW = w
        lastH = h
      }
      const ctx = canvas.getContext('2d')
      if (ctx) paint(ctx, w, h, id, overview, zoomRef.current)
      const deck = engine.decks[id]
      canvas.classList.toggle('is-empty', !deck.loaded)
      canvas.dataset.loopOn = deck.loopOn ? '1' : '0'
      canvas.dataset.loopIn = deck.loopIn == null ? '' : deck.loopIn.toFixed(3)
      canvas.dataset.loopOut = deck.loopOut == null ? '' : deck.loopOut.toFixed(3)
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [id, overview])

  function targetTime(event: React.PointerEvent<HTMLCanvasElement>) {
    const deck = engine.decks[id]
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    if (overview) return ratio * deck.duration
    const beat = 60 / Math.max(1, deck.originalBpm)
    const windowSec = (64 / zoomRef.current) * beat
    const start = deck.playhead - windowSec / 2
    return start + ratio * windowSec
  }

  function seekAt(event: React.PointerEvent<HTMLCanvasElement>) {
    const deck = engine.decks[id]
    if (!deck.loaded || deck.duration <= 0) return
    const time = targetTime(event)
    const adjust = engine.loopAdjust[id]
    if (adjust === 'in' && deck.loopIn != null) {
      engine.nudgeLoop(id, Math.round((time - deck.loopIn) * engine.sampleRate))
      return
    }
    if (adjust === 'out' && deck.loopOut != null) {
      engine.nudgeLoop(id, Math.round((time - deck.loopOut) * engine.sampleRate))
      return
    }
    if (engine.needleLock && deck.playing && !event.shiftKey && event.pointerType !== 'mouse') {
      if (!overview) engine.flash('Needle Lock is on. Pause, or hold Shift, to jump.')
      return
    }
    engine.seek(id, time)
  }


  function pointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    if (!engine.decks[id].loaded) {
      loadTap.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY }
      return
    }
    loadTap.current = null
    const deck = engine.decks[id]
    if (engine.needleLock && deck.playing && !event.shiftKey) {
      engine.flash('Needle Lock is on. Pause the deck, or hold Shift, to jump.')
      return
    }
    seekAt(event)
  }

  function pointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const tap = loadTap.current
    if (!tap || tap.pointer !== event.pointerId) return
    loadTap.current = null
    const moved = Math.hypot(event.clientX - tap.x, event.clientY - tap.y)
    if (moved < 14 && !engine.decks[id].loaded) onOpenLibrary?.(id)
  }

  return (
    <canvas
      ref={ref}
      className={`wave touch ${overview ? 'overview' : 'detail'} deck-${id.toLowerCase()}`}
      data-testid={overview ? `overview-${id.toLowerCase()}` : `waveform-${id.toLowerCase()}`}
      aria-label={engine.decks[id].loaded ? `Deck ${id} waveform` : `Load a track on Deck ${id}`}
      onPointerDown={pointerDown}
      onPointerMove={(event) => {
        if (loadTap.current) return
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        const deck = engine.decks[id]
        if (engine.needleLock && deck.playing && !event.shiftKey) return
        seekAt(event)
      }}
      onPointerUp={pointerUp}
      onPointerCancel={() => {
        loadTap.current = null
      }}
      onContextMenu={(event) => event.preventDefault()}
    />
  )
}

function paint(ctx: CanvasRenderingContext2D, w: number, h: number, id: DeckId, overview: boolean, zoom: number) {
  const deck = engine.decks[id]
  const accent = id === 'A' ? '#00e5ff' : '#ff2e93'
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#0c1018'
  ctx.fillRect(0, 0, w, h)
  if (!deck.loaded || !deck.waveform || deck.duration <= 0) {
    const scale = Math.min(2, window.devicePixelRatio || 1)
    ctx.fillStyle = 'rgba(232,237,247,0.45)'
    ctx.font = `600 ${Math.round(Math.max(11, Math.min(16, (h / scale) * 0.22)) * scale)}px Outfit, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(overview ? '' : `Deck ${id} · Tap to load`, w / 2, h / 2)
    return
  }
  const beat = 60 / Math.max(1, deck.originalBpm)
  const windowSec = overview ? deck.duration : (64 / zoom) * beat
  const start = overview ? 0 : deck.playhead - windowSec / 2
  const end = start + windowSec
  drawBands(ctx, deck.waveform, w, h, start, end, deck.duration)
  drawGrid(ctx, w, h, start, end, beat, deck.gridOffset)
  const regionStart = deck.loopIn ?? (deck.loopEnd > deck.loopStart ? deck.loopStart : null)
  const regionEnd = deck.loopOut ?? (deck.loopOn ? deck.loopEnd : null)
  if (regionStart != null && regionEnd != null && regionEnd > regionStart) {
    shade(ctx, w, h, start, end, regionStart, regionEnd, deck.loopOn ? 'rgba(61,255,154,0.28)' : 'rgba(61,255,154,0.14)')
  } else if (deck.loopOn) {
    shade(ctx, w, h, start, end, deck.loopStart, deck.loopEnd, 'rgba(61,255,154,0.28)')
  }
  if (deck.loopIn != null) marker(ctx, w, h, start, end, deck.loopIn, '#3dff9a', overview ? 0 : 8, overview ? '' : 'IN')
  if (deck.loopOut != null) marker(ctx, w, h, start, end, deck.loopOut, '#ffd23f', overview ? 0 : 8, overview ? '' : 'OUT')
  deck.cues.forEach((cue, index) => {
    if (cue == null) return
    marker(ctx, w, h, start, end, cue, PAD_COLORS[index] || accent, overview ? 0 : 7)
  })
  if (deck.slip && !overview) marker(ctx, w, h, start, end, deck.sliphead, 'rgba(255,255,255,0.45)', 0)
  marker(ctx, w, h, start, end, deck.playhead, accent, 0)
  if (overview && deck.duration > 0) {
    const remain = deck.duration - deck.playhead
    if (remain < 30) {
      const blink = remain < 15 ? (Math.floor(performance.now() / 180) % 2 === 0) : (Math.floor(performance.now() / 420) % 2 === 0)
      if (blink) {
        const x = (deck.playhead / deck.duration) * w
        ctx.fillStyle = remain < 15 ? 'rgba(255,51,85,0.35)' : 'rgba(255,210,63,0.28)'
        ctx.fillRect(x, 0, w - x, h)
      }
    }
  }
  if (!overview) {
    ctx.fillStyle = accent
    const scale = Math.min(2, window.devicePixelRatio || 1)
    ctx.font = `600 ${Math.round(Math.max(10, Math.min(13, (h / scale) * 0.14)) * scale)}px JetBrains Mono, monospace`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(`${id}  ${formatTime(Math.max(0, deck.playhead))}`, 8, 6)
  }
}

function drawBands(ctx: CanvasRenderingContext2D, wave: Waveform, w: number, h: number, start: number, end: number, duration: number) {
  const layers: { data: Float32Array; color: string; gain: number }[] = [
    { data: wave.high, color: 'rgba(0,229,255,0.85)', gain: 0.96 },
    { data: wave.mid, color: 'rgba(120,220,90,0.9)', gain: 0.72 },
    { data: wave.low, color: 'rgba(255,107,53,0.95)', gain: 0.5 },
  ]
  const mid = h / 2
  const span = end - start
  for (const layer of layers) {
    ctx.beginPath()
    let drawing = false
    for (let x = 0; x < w; x++) {
      const time = start + (x / Math.max(1, w - 1)) * span
      if (time < 0 || time >= duration) continue
      const amp = samplePeak(layer.data, time, duration) * layer.gain * (h * 0.46)
      if (!drawing) {
        ctx.moveTo(x, mid)
        drawing = true
      }
      ctx.lineTo(x, mid - amp)
    }
    for (let x = w - 1; x >= 0; x--) {
      const time = start + (x / Math.max(1, w - 1)) * span
      if (time < 0 || time >= duration) continue
      const amp = samplePeak(layer.data, time, duration) * layer.gain * (h * 0.46)
      ctx.lineTo(x, mid + amp)
    }
    if (!drawing) continue
    ctx.closePath()
    ctx.fillStyle = layer.color
    ctx.fill()
  }
}

function samplePeak(data: Float32Array, time: number, duration: number) {
  if (duration <= 0 || data.length === 0 || time < 0 || time >= duration) return 0
  const index = Math.floor((time / duration) * data.length)
  if (index < 0 || index >= data.length) return 0
  return data[index]
}

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number, start: number, end: number, beat: number, offset: number) {
  const span = end - start
  if (span <= 0) return
  const first = offset + Math.ceil((Math.max(0, start) - offset) / beat - 1e-6) * beat
  for (let time = Math.max(0, first); time < end; time += beat) {
    const x = ((time - start) / span) * w
    const bar = Math.round((time - offset) / beat) % 4 === 0
    ctx.fillStyle = bar ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.1)'
    ctx.fillRect(x, 0, bar ? 1.5 : 1, h)
  }
}

function shade(ctx: CanvasRenderingContext2D, w: number, h: number, start: number, end: number, a: number, b: number, color: string) {
  const span = end - start
  const x1 = ((a - start) / span) * w
  const x2 = ((b - start) / span) * w
  ctx.fillStyle = color
  ctx.fillRect(Math.min(x1, x2), 0, Math.abs(x2 - x1), h)
}

function marker(ctx: CanvasRenderingContext2D, w: number, h: number, start: number, end: number, time: number, color: string, head: number, label = '') {
  const span = end - start
  if (span <= 0) return
  const x = ((time - start) / span) * w
  if (x < -4 || x > w + 4) return
  ctx.fillStyle = color
  ctx.fillRect(x - 1.5, 0, 3, h)
  if (head > 0) {
    ctx.beginPath()
    ctx.moveTo(x - head, 0)
    ctx.lineTo(x + head, 0)
    ctx.lineTo(x, head + 2)
    ctx.fill()
  }
  if (label) {
    const scale = Math.min(2, window.devicePixelRatio || 1)
    ctx.font = `700 ${Math.round(10 * scale)}px Outfit, sans-serif`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'bottom'
    ctx.fillText(label, Math.min(w - 28 * scale, x + 4), h - 4)
  }
}
