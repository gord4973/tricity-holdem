import { useEffect, useRef, useState } from 'react'
import { formatClock } from '../audio/camelot'
import { useCatalogRevision } from '../hooks'
import { subscribeMeters } from '../meters'
import { catalog, engine } from '../studio'

export function RecorderDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useCatalogRevision()
  const [format, setFormat] = useState<'wav' | 'compressed'>('wav')
  const [live, setLive] = useState({ seconds: 0, peak: 0, bytes: 0, active: false })
  const player = useRef<HTMLAudioElement | null>(null)
  const playerUrl = useRef('')

  useEffect(() => {
    if (!open) return
    return subscribeMeters(() => {
      const rec = engine.recording
      setLive({ seconds: rec.seconds, peak: rec.peak, bytes: rec.bytes, active: rec.active })
    })
  }, [open])

  useEffect(() => {
    return () => {
      player.current?.pause()
      if (playerUrl.current) URL.revokeObjectURL(playerUrl.current)
    }
  }, [])

  if (!open) return null

  function play(id: string) {
    const rec = catalog.recordings.find((item) => item.id === id)
    if (!rec) return
    player.current?.pause()
    if (playerUrl.current) URL.revokeObjectURL(playerUrl.current)
    const url = URL.createObjectURL(rec.blob)
    playerUrl.current = url
    const audio = new Audio(url)
    player.current = audio
    void audio.play()
  }

  async function share(id: string) {
    const rec = catalog.recordings.find((item) => item.id === id)
    if (!rec) return
    const filename = withExt(rec.name, rec.mime)
    const file = new File([rec.blob], filename, { type: rec.mime || 'audio/wav' })
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: rec.name })
        return
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
      }
    }
    download(file, filename)
  }

  return (
    <div className="overlay" data-testid="recorder-panel" role="dialog" aria-label="Mix recorder">
      <div className="sheet narrow">
        <header className="sheet-bar">
          <strong>Master mix recorder</strong>
          <button type="button" onClick={onClose}>Close</button>
        </header>
        <div className="route-body">
          <p>Records the post-fader master: scratches, loops, EQ, effects, and the sampler. Takes are stored in this browser, then downloaded or shared to Files, iCloud, Drive, or OneDrive. A take stops automatically at 12 minutes.</p>
          <div className="mode-picks">
            <button type="button" className={format === 'wav' ? 'on' : ''} onClick={() => setFormat('wav')}>Lossless WAV</button>
            <button type="button" className={format === 'compressed' ? 'on' : ''} onClick={() => setFormat('compressed')}>Compressed</button>
          </div>
          <div className="rec-live" data-testid="rec-status">
            <b>{live.active ? 'Recording' : 'Ready'}</b>
            <span>{formatClock(live.seconds)}</span>
            <span>Peak {Math.round(live.peak * 100)}%</span>
            <span>{formatBytes(live.bytes)}</span>
            <i className="peak" style={{ width: `${Math.min(100, live.peak * 100)}%` }} />
          </div>
          <button
            type="button"
            className={live.active ? 'on go' : 'go'}
            data-testid="rec-toggle"
            onClick={() => {
              if (engine.recording.active) void engine.stopRecording()
              else engine.startRecording(format)
            }}
          >
            {live.active ? 'Stop and save' : 'Record master'}
          </button>
          <div className="vault">
            {catalog.recordings.map((rec) => (
              <article key={rec.id}>
                <input
                  value={rec.name}
                  aria-label={`Rename ${rec.name}`}
                  onChange={(event) => void catalog.renameRecording(rec.id, event.target.value)}
                />
                <em>{formatClock(rec.duration)} · {formatBytes(rec.bytes)}</em>
                <div className="pair">
                  <button type="button" onClick={() => play(rec.id)}>Play</button>
                  <button type="button" onClick={() => download(rec.blob, withExt(rec.name, rec.mime))}>Download</button>
                  <button type="button" onClick={() => void share(rec.id)}>Share</button>
                  <button type="button" onClick={() => void catalog.deleteRecording(rec.id)}>Delete</button>
                </div>
              </article>
            ))}
            {!catalog.recordings.length ? <p className="empty">No recordings yet.</p> : null}
          </div>
        </div>
      </div>
    </div>
  )
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function withExt(name: string, mime: string) {
  if (/\.(wav|webm|m4a|mp4)$/i.test(name)) return name
  const ext = mime.includes('wav') ? 'wav' : mime.includes('mp4') ? 'm4a' : 'webm'
  return `${name}.${ext}`
}

function download(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.click()
  URL.revokeObjectURL(href)
}
