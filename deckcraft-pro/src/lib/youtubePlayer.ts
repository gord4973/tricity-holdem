import type { DeckId } from '../audio/types'
import { readDualYoutubePlay } from './dualYoutube'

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
  loadVideoById: (video: string | { videoId: string; startSeconds?: number }) => void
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
  lastPlayCommandAt: number
  resumeBurst: number
  resumeWindow: number
  lastResumeAt: number
  sawPlaying: boolean
}

type SamplePlayer = {
  player: YoutubePlayer | null
  host: HTMLElement | null
  videoId: string
  ready: boolean
  wantPlay: boolean
  inSec: number
  outSec: number
  loop: boolean
  padIndex: number
  volume: number
  creating: Promise<void> | null
  lastPlayCommandAt: number
  entered: boolean
  lastSeekAt: number
}

const DECK_EMBED_HOST: Record<DeckId, string> = {
  A: 'https://www.youtube.com',
  B: 'https://www.youtube-nocookie.com',
}

const decks: Record<DeckId, DeckPlayer> = {
  A: emptyDeck(),
  B: emptyDeck(),
}

const sample: SamplePlayer = {
  player: null,
  host: null,
  videoId: '',
  ready: false,
  wantPlay: false,
  inSec: 0,
  outSec: 0,
  loop: false,
  padIndex: -1,
  volume: 80,
  creating: null,
  lastPlayCommandAt: 0,
  entered: false,
  lastSeekAt: 0,
}

let apiPromise: Promise<YoutubeNamespace> | null = null
let pollTimer = 0
let sampleTimer = 0
let listener: ((id: DeckId, time: number, duration: number, playing: boolean, ended: boolean) => void) | null = null
let readyListener: ((id: DeckId) => void) | null = null
let pauseListener: ((id: DeckId) => void) | null = null
let blockedListener: ((id: DeckId) => void) | null = null
let sampleListener: ((padIndex: number, time: number, playing: boolean, ended: boolean) => void) | null = null
let keepAliveTimer = 0
let keepAliveUntil = 0
let blockedNotified = false
let dualPlay = readDualYoutubePlay()

export function setYoutubeDualPlay(on: boolean) {
  dualPlay = on
  if (!on) stopKeepAlive()
}

function emptyDeck(): DeckPlayer {
  return {
    player: null,
    host: null,
    videoId: '',
    ready: false,
    wantPlay: false,
    lastPlayCommandAt: 0,
    resumeBurst: 0,
    resumeWindow: 0,
    lastResumeAt: 0,
    sawPlaying: false,
  }
}

export function onYoutubeTick(next: typeof listener) {
  listener = next
}

export function onYoutubeReady(next: typeof readyListener) {
  readyListener = next
}

export function onYoutubePaused(next: typeof pauseListener) {
  pauseListener = next
}

export function onYoutubeBlocked(next: typeof blockedListener) {
  blockedListener = next
}

export function onYoutubeSampleTick(next: typeof sampleListener) {
  sampleListener = next
}

export function mountYoutubeHost(id: DeckId, host: HTMLElement | null) {
  decks[id].host = host
}

export function mountYoutubeSamplerHost(host: HTMLElement | null) {
  sample.host = host
}

export function youtubeDeckEmbedHost(id: DeckId) {
  return DECK_EMBED_HOST[id]
}

export async function cueYoutubeDeck(id: DeckId, videoId: string) {
  const YT = await loadApi()
  const slot = decks[id]
  if (!slot.host) throw new Error('YouTube player is not ready on this deck yet.')
  slot.videoId = videoId
  slot.ready = false
  slot.sawPlaying = false
  if (slot.player && typeof slot.player.cueVideoById === 'function') {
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
      host: DECK_EMBED_HOST[id],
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
        onStateChange: (event: { data: number }) => {
          handleDeckState(id, event.data)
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
  const slot = decks[id]
  slot.wantPlay = true
  slot.lastPlayCommandAt = Date.now()
  slot.resumeBurst = 0
  readyPlayer(id)?.playVideo()
  if (dualPlay) scheduleKeepAlive()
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
  slot.sawPlaying = false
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

export function youtubeDeckVideoId(id: DeckId) {
  return decks[id].videoId || ''
}

export async function prepareYoutubeSampler() {
  if (!sample.host) return
  await ensureSamplePlayer()
}

export async function playYoutubeSample(options: {
  videoId: string
  inSec: number
  outSec: number
  loop: boolean
  volume: number
  padIndex: number
}) {
  sample.videoId = options.videoId
  sample.inSec = options.inSec
  sample.outSec = options.outSec
  sample.loop = options.loop
  sample.padIndex = options.padIndex
  sample.volume = options.volume
  sample.wantPlay = true
  sample.entered = false
  sample.lastSeekAt = Date.now()
  sample.lastPlayCommandAt = Date.now()
  if (dualPlay) scheduleKeepAlive()
  await ensureSamplePlayer()
  const player = sample.player
  if (!player || !sample.ready) throw new Error('YouTube sampler is not ready yet.')
  if (!sample.wantPlay || sample.padIndex !== options.padIndex) return
  player.setVolume(Math.max(0, Math.min(100, Math.round(sample.volume))))
  if (typeof player.loadVideoById === 'function') {
    player.loadVideoById({ videoId: options.videoId, startSeconds: options.inSec })
  }
  player.seekTo(options.inSec, true)
  player.playVideo()
  startSamplePoll()
}

export function stopYoutubeSample() {
  sample.wantPlay = false
  sample.entered = false
  try {
    sample.player?.pauseVideo()
  } catch {
    /* player already gone */
  }
  stopSamplePoll()
}

export function volumeYoutubeSample(volume: number) {
  sample.volume = volume
  if (!sample.player || typeof sample.player.setVolume !== 'function') return
  sample.player.setVolume(Math.max(0, Math.min(100, Math.round(volume))))
}

export function youtubeSamplePad() {
  return sample.wantPlay ? sample.padIndex : -1
}

function handleDeckState(id: DeckId, state: number) {
  const slot = decks[id]
  if (state === 1) {
    slot.sawPlaying = true
    slot.resumeBurst = 0
    return
  }
  if (state !== 2 || !slot.wantPlay) return
  if (dualPlay && Date.now() < keepAliveUntil) return
  if (!slot.sawPlaying) return
  slot.wantPlay = false
  pauseListener?.(id)
}

function stopKeepAlive() {
  keepAliveUntil = 0
  if (!keepAliveTimer) return
  window.clearInterval(keepAliveTimer)
  keepAliveTimer = 0
}

function scheduleKeepAlive() {
  if (!dualPlay) return
  keepAliveUntil = Date.now() + 1800
  blockedNotified = false
  if (keepAliveTimer) return
  keepAliveTimer = window.setInterval(() => {
    reviveWantedPlayers()
    if (Date.now() < keepAliveUntil) return
    window.clearInterval(keepAliveTimer)
    keepAliveTimer = 0
    reportBlockedPlayers()
  }, 160)
}

function reviveWantedPlayers() {
  for (const id of ['A', 'B'] as DeckId[]) {
    const slot = decks[id]
    const player = readyPlayer(id)
    if (!slot.wantPlay || !player) continue
    try {
      const state = player.getPlayerState()
      if (state === 1 || state === 3 || state === 0) continue
      slot.resumeBurst += 1
      player.playVideo()
    } catch {
      /* player is between loads */
    }
  }
  if (!sample.wantPlay || !sample.player || !sample.ready) return
  try {
    const state = sample.player.getPlayerState()
    if (state === 1 || state === 3) return
    sample.player.playVideo()
    if (sample.player.getCurrentTime() + 0.05 < sample.inSec || sample.player.getCurrentTime() >= sample.outSec - 0.02) {
      sample.player.seekTo(sample.inSec, true)
    }
  } catch {
    /* sampler is between loads */
  }
}

function reportBlockedPlayers() {
  if (blockedNotified) return
  for (const id of ['A', 'B'] as DeckId[]) {
    const slot = decks[id]
    const player = readyPlayer(id)
    if (!slot.wantPlay || !player || !slot.sawPlaying) continue
    try {
      if (player.getPlayerState() === 1) continue
    } catch {
      continue
    }
    slot.wantPlay = false
    pauseListener?.(id)
    blockedListener?.(id)
    blockedNotified = true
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
        if (state === 2) handleDeckState(id, 2)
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

async function ensureSamplePlayer() {
  if (sample.player && sample.ready) return
  if (sample.creating) {
    await sample.creating
    return
  }
  if (!sample.host) throw new Error('YouTube sampler is not mounted yet.')
  sample.creating = (async () => {
    const YT = await loadApi()
    if (sample.player && sample.ready) return
    await new Promise<void>((resolve, reject) => {
      const player = new YT.Player(sample.host as HTMLElement, {
        width: 160,
        height: 90,
        host: 'https://youtube.com',
        playerVars: {
          playsinline: 1,
          controls: 0,
          rel: 0,
          modestbranding: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            sample.player = player
            sample.ready = true
            resolve()
          },
          onError: () => {
            reject(new Error('YouTube could not play this sampler loop.'))
          },
        },
      })
      sample.player = player
    })
  })()
  try {
    await sample.creating
  } finally {
    sample.creating = null
  }
}

function startSamplePoll() {
  if (sampleTimer) return
  sampleTimer = window.setInterval(() => {
    const player = sample.player
    if (!player || !sample.wantPlay || typeof player.getCurrentTime !== 'function') return
    try {
      const time = player.getCurrentTime() || 0
      const state = player.getPlayerState()
      const inside = time >= sample.inSec - 0.08 && time < sample.outSec - 0.02
      // YouTube keeps reporting the previous clock for a short time after loadVideoById.
      // A leftover time past OUT must not count as the end of this slice.
      if (!sample.entered) {
        if (inside && (state === 1 || state === 3)) {
          sample.entered = true
        } else {
          if (Date.now() - sample.lastSeekAt > 180) {
            player.seekTo(sample.inSec, true)
            sample.lastSeekAt = Date.now()
          }
          if (state !== 1 && state !== 3) player.playVideo()
          sampleListener?.(sample.padIndex, sample.inSec, state === 1 || state === 3, false)
          return
        }
      }
      if (time + 0.02 < sample.inSec && state === 1) player.seekTo(sample.inSec, true)
      if (time >= sample.outSec - 0.05) {
        if (sample.loop) {
          player.seekTo(sample.inSec, true)
          sample.lastSeekAt = Date.now()
          if (state !== 1) player.playVideo()
          sampleListener?.(sample.padIndex, sample.inSec, true, false)
          return
        }
        sample.wantPlay = false
        sample.entered = false
        player.pauseVideo()
        const padIndex = sample.padIndex
        stopSamplePoll()
        sampleListener?.(padIndex, sample.outSec, false, true)
        return
      }
      sampleListener?.(sample.padIndex, time, state === 1, false)
    } catch {
      /* player is between loads */
    }
  }, 80)
}

function stopSamplePoll() {
  if (!sampleTimer) return
  window.clearInterval(sampleTimer)
  sampleTimer = 0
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
