import type { DeckId } from '../audio/types'

type YoutubePlayer = {
  playVideo: () => void
  pauseVideo: () => void
  seekTo: (seconds: number, allowSeekAhead: boolean) => void
  setPlaybackRate: (rate: number) => void
  getAvailablePlaybackRates: () => number[]
  setVolume: (volume: number) => void
  getCurrentTime: () => number
  getDuration: () => number
  getPlayerState: () => number
  loadVideoById: (videoId: string) => void
  cueVideoById: (videoId: string) => void
  destroy: () => void
}

type YoutubeNamespace = {
  Player: new (element: HTMLElement | string, options: Record<string, unknown>) => YoutubePlayer
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number; CUED: number }
}

declare global {
  interface Window {
    YT?: YoutubeNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

type DeckPlayer = {
  player: YoutubePlayer | null
  host: HTMLElement | null
  videoId: string
  ready: boolean
  wantPlay: boolean
}

const decks: Record<DeckId, DeckPlayer> = {
  A: { player: null, host: null, videoId: '', ready: false, wantPlay: false },
  B: { player: null, host: null, videoId: '', ready: false, wantPlay: false },
}

let apiPromise: Promise<YoutubeNamespace> | null = null
let pollTimer = 0
let listener: ((id: DeckId, time: number, duration: number, playing: boolean, ended: boolean) => void) | null = null
let readyListener: ((id: DeckId) => void) | null = null

export function onYoutubeTick(next: typeof listener) {
  listener = next
}

export function onYoutubeReady(next: typeof readyListener) {
  readyListener = next
}

export function mountYoutubeHost(id: DeckId, host: HTMLElement | null) {
  decks[id].host = host
}

export async function cueYoutubeDeck(id: DeckId, videoId: string) {
  const YT = await loadApi()
  const slot = decks[id]
  if (!slot.host) throw new Error('YouTube player is not ready on this deck yet.')
  slot.videoId = videoId
  slot.ready = false
  if (slot.player && typeof slot.player.cueVideoById === 'function') {
    slot.ready = false
    slot.player.cueVideoById(videoId)
    slot.ready = true
    startPoll()
    readyListener?.(id)
    if (slot.wantPlay) slot.player.playVideo()
    return
  }
  await new Promise<void>((resolve, reject) => {
    const player = new YT.Player(slot.host as HTMLElement, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: {
        playsinline: 1,
        controls: 1,
        rel: 0,
        modestbranding: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          slot.player = player
          slot.ready = true
          startPoll()
          readyListener?.(id)
          if (slot.wantPlay) player.playVideo()
          resolve()
        },
        onError: () => {
          reject(new Error('YouTube could not play this video on the deck.'))
        },
      },
    })
    slot.player = player
    slot.ready = false
  })
}

function readyPlayer(id: DeckId) {
  const slot = decks[id]
  const player = slot.player
  if (!slot.ready || !player || typeof player.playVideo !== 'function') return null
  return player
}

export function playYoutubeDeck(id: DeckId) {
  decks[id].wantPlay = true
  readyPlayer(id)?.playVideo()
}

export function pauseYoutubeDeck(id: DeckId) {
  decks[id].wantPlay = false
  readyPlayer(id)?.pauseVideo()
}

export function seekYoutubeDeck(id: DeckId, seconds: number, allowSeekAhead = true) {
  readyPlayer(id)?.seekTo(Math.max(0, seconds), allowSeekAhead)
}

export function youtubeDeckRates(id: DeckId) {
  const player = readyPlayer(id)
  if (!player || typeof player.getAvailablePlaybackRates !== 'function') return [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
  try {
    const rates = player.getAvailablePlaybackRates()
    return rates?.length ? rates : [1]
  } catch {
    return [1]
  }
}

export function nearestYoutubeRate(id: DeckId, rate: number) {
  const available = youtubeDeckRates(id)
  return available.reduce((best, value) => (Math.abs(value - rate) < Math.abs(best - rate) ? value : best), available[0] || 1)
}

export function rateYoutubeDeck(id: DeckId, rate: number) {
  const player = readyPlayer(id)
  if (!player || typeof player.setPlaybackRate !== 'function') return
  const available = typeof player.getAvailablePlaybackRates === 'function'
    ? player.getAvailablePlaybackRates()
    : [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
  const nearest = available.reduce((best, value) => (Math.abs(value - rate) < Math.abs(best - rate) ? value : best), available[0] || 1)
  player.setPlaybackRate(nearest)
}

export function volumeYoutubeDeck(id: DeckId, volume: number) {
  const player = readyPlayer(id)
  if (!player || typeof player.setVolume !== 'function') return
  player.setVolume(Math.max(0, Math.min(100, Math.round(volume))))
}

export function stopYoutubeDeck(id: DeckId) {
  const slot = decks[id]
  try {
    readyPlayer(id)?.pauseVideo()
  } catch {
    /* player already gone */
  }
  slot.videoId = ''
  slot.ready = false
  slot.wantPlay = false
  if (!decks.A.videoId && !decks.B.videoId) stopPoll()
}

export function youtubeDeckTime(id: DeckId) {
  try {
    const player = readyPlayer(id)
    return player && typeof player.getCurrentTime === 'function' ? player.getCurrentTime() || 0 : 0
  } catch {
    return 0
  }
}

export function youtubeDeckDuration(id: DeckId) {
  try {
    const player = readyPlayer(id)
    return player && typeof player.getDuration === 'function' ? player.getDuration() || 0 : 0
  } catch {
    return 0
  }
}

function startPoll() {
  if (pollTimer) return
  pollTimer = window.setInterval(() => {
    for (const id of ['A', 'B'] as DeckId[]) {
      const slot = decks[id]
      const player = readyPlayer(id)
      if (!player || !slot.videoId) continue
      try {
        const state = player.getPlayerState()
        const playing = state === 1
        const ended = state === 0
        listener?.(id, player.getCurrentTime() || 0, player.getDuration() || 0, playing, ended)
      } catch {
        /* player is between loads */
      }
    }
  }, 200)
}

function stopPoll() {
  if (!pollTimer) return
  window.clearInterval(pollTimer)
  pollTimer = 0
}

function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (!apiPromise) {
    apiPromise = new Promise<YoutubeNamespace>((resolve, reject) => {
      const previous = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => {
        previous?.()
        if (window.YT?.Player) resolve(window.YT)
        else reject(new Error('YouTube player API did not start.'))
      }
      const existing = document.querySelector('script[data-deckcraft-youtube]')
      if (!existing) {
        const script = document.createElement('script')
        script.src = 'https://www.youtube.com/iframe_api'
        script.async = true
        script.dataset.deckcraftYoutube = '1'
        script.onerror = () => reject(new Error('YouTube player API could not be loaded.'))
        document.head.appendChild(script)
      }
      window.setTimeout(() => {
        if (window.YT?.Player) resolve(window.YT)
      }, 8000)
    })
  }
  return apiPromise
}
