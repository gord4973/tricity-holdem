import { useEffect, useRef, useState } from 'react'
import type { DeckId } from '../audio/types'
import { engine } from '../studio'
import type { YoutubeSong } from '../lib/youtubeCatalog'
import { safeYoutubeSearchUrl } from '../lib/youtubeCatalog'
import { parseYoutubeVideoId, saveYoutubeVideoId } from '../lib/youtubeIds'
import { cueYoutubeDeck, mountYoutubeHost } from '../lib/youtubePlayer'

export function YoutubeDeckChrome({
  id,
  pending,
  onPendingLoad,
}: {
  id: DeckId
  pending: YoutubeSong | null
  onPendingLoad: (song: YoutubeSong, videoId: string) => void
}) {
  const deck = engine.decks[id]
  const hostRef = useRef<HTMLDivElement>(null)
  const [paste, setPaste] = useState('')

  useEffect(() => {
    mountYoutubeHost(id, hostRef.current)
    return () => mountYoutubeHost(id, null)
  }, [id, deck.youtube])

  useEffect(() => {
    if (!deck.youtube || !deck.videoId) return
    let cancelled = false
    void cueYoutubeDeck(id, deck.videoId).catch((error: unknown) => {
      if (!cancelled) engine.flash(error instanceof Error ? error.message : 'YouTube could not start on this deck.')
    })
    return () => {
      cancelled = true
    }
  }, [id, deck.youtube, deck.videoId])

  if (!deck.youtube && !pending) return null

  const search = pending ? safeYoutubeSearchUrl(pending.youtubeSearchUrl) : ''

  return (
    <div className="yt-deck" data-testid={`youtube-deck-${id.toLowerCase()}`}>
      {deck.youtube ? (
        <p className="yt-pill" data-testid={`youtube-pill-${id.toLowerCase()}`}>
          YouTube Stream — platter scrubs the timeline • Both decks can play together • Link MP3 for EQ, stems, and FX
        </p>
      ) : null}
      {pending ? (
        <div className="yt-pending">
          <p>Paste a YouTube URL or video id for {pending.title}, then load it on this deck.</p>
          <input
            data-testid={`youtube-deck-paste-${id.toLowerCase()}`}
            value={paste}
            onChange={(event) => setPaste(event.target.value)}
            placeholder="Paste YouTube URL / Video ID"
            aria-label={`Paste YouTube URL for Deck ${id}`}
          />
          <button
            type="button"
            data-testid={`youtube-deck-load-${id.toLowerCase()}`}
            onClick={() => {
              const videoId = parseYoutubeVideoId(paste)
              if (!videoId) {
                engine.flash('Paste a YouTube URL or 11-character video id.')
                return
              }
              saveYoutubeVideoId(pending.id, videoId)
              onPendingLoad(pending, videoId)
            }}
          >
            Load pasted video
          </button>
          {search ? (
            <a href={search} target="_blank" rel="noopener noreferrer" data-testid={`youtube-deck-find-${id.toLowerCase()}`}>
              Find on YouTube
            </a>
          ) : null}
        </div>
      ) : null}
      <div className={`yt-frame ${deck.youtube ? '' : 'is-idle'}`} ref={hostRef} data-testid={`youtube-frame-${id.toLowerCase()}`} />
    </div>
  )
}
