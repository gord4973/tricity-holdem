import { useEffect, useRef, useState } from 'react'
import type { Waveform } from '../audio/types'
import { sliceAudioBuffer } from '../audio/wav'
import { catalog, engine } from '../studio'
import type { TrackRecord } from '../lib/db'

export function TouchPreview({ track }: { track: TrackRecord }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [playhead, setPlayhead] = useState<number | null>(null)
  const wave = catalog.waveFor(track.id)

  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const ctx = node.getContext('2d')
    if (!ctx) return
    const w = node.width
    const h = node.height
    ctx.fillStyle = '#0c1018'
    ctx.fillRect(0, 0, w, h)
    if (!wave) return
    ctx.fillStyle = '#00e5ff'
    for (let x = 0; x < w; x++) {
      const amp = sample(wave, x / w) * h * 0.45
      ctx.fillRect(x, h / 2 - amp, 1, amp * 2)
    }
    if (playhead != null) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(playhead * w, 0, 1, h)
    }
  }, [wave, playhead, track.id])

  async function previewAt(ratio: number) {
    if (!engine.ctx) return
    try {
      const buffer = await catalog.materialize(engine.ctx, track)
      const start = Math.max(0, Math.min(buffer.duration - 0.2, ratio * buffer.duration))
      engine.preview(sliceAudioBuffer(engine.ctx, buffer, start, Math.min(buffer.duration, start + 8)), true)
      setPlayhead(ratio)
    } catch (error) {
      engine.flash(error instanceof Error ? error.message : 'Preview failed.')
    }
  }

  return (
    <canvas
      ref={canvas}
      className="mini-wave"
      width={72}
      height={22}
      data-testid={`touch-preview-${track.id}`}
      data-help="touch-preview"
      aria-label={`Preview ${track.title} from a tapped point`}
      onPointerDown={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        void previewAt(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)))
      }}
    />
  )
}

function sample(wave: Waveform, ratio: number) {
  const index = Math.max(0, Math.min(wave.buckets - 1, Math.floor(ratio * wave.buckets)))
  return Math.max(wave.low[index] || 0, wave.mid[index] || 0, wave.high[index] || 0)
}
