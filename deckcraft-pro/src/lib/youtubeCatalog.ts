import { matchesSearch, searchTokens } from './search'

export type YoutubeSong = {
  id: string
  rank: number
  title: string
  artist: string
  decade: string
  genre: string
  bpm: number | null
  key: string | null
  durationSec: number | null
  top500: boolean
  crowdPleaser: boolean
  chartYear: number | null
  chartRank: number | null
  chartTier: string
  youtubeQuery: string
  youtubeSearchUrl: string
  searchText: string
}

export type YoutubeChip = 'all' | 'top500' | 'crowd' | string
export type YoutubeSort = 'rank' | 'title' | 'artist' | 'bpm' | 'year'
export type BpmBand = 'all' | 'lt100' | '100-119' | '120-135' | '136'

let cache: YoutubeSong[] | null = null
let pending: Promise<YoutubeSong[]> | null = null

export function youtubeCatalogUrl() {
  const base = import.meta.env.BASE_URL || '/'
  return `${base}data/youtube-catalog.json`
}

export function safeYoutubeSearchUrl(input: string) {
  try {
    const url = new URL(input)
    if (url.protocol !== 'https:') return ''
    if (url.hostname !== 'www.youtube.com' && url.hostname !== 'youtube.com') return ''
    return url.toString()
  } catch {
    return ''
  }
}

export async function loadYoutubeCatalog() {
  if (cache) return cache
  if (!pending) {
    pending = fetch(youtubeCatalogUrl())
      .then(async (response) => {
        if (!response.ok) throw new Error('YouTube Songs catalog could not be loaded.')
        const data = await response.json() as { songs?: unknown }
        const songs = Array.isArray(data.songs) ? data.songs.map(readSong).filter((song): song is YoutubeSong => !!song) : []
        if (!songs.length) throw new Error('YouTube Songs catalog is empty.')
        cache = songs
        return songs
      })
      .catch((error) => {
        pending = null
        throw error
      })
  }
  return pending
}

export function filterYoutubeSongs(
  songs: YoutubeSong[],
  query: string,
  chip: YoutubeChip,
  decade: string,
  genre: string,
  bpm: BpmBand,
) {
  const tokens = searchTokens(query)
  return songs.filter((song) => {
    if (chip === 'top500' && !song.top500) return false
    if (chip === 'crowd' && !song.crowdPleaser) return false
    if (decade !== 'all' && song.decade !== decade) return false
    if (genre !== 'all' && song.genre !== genre) return false
    if (bpm !== 'all') {
      if (song.bpm == null) return false
      if (bpm === 'lt100' && !(song.bpm < 100)) return false
      if (bpm === '100-119' && !(song.bpm >= 100 && song.bpm <= 119)) return false
      if (bpm === '120-135' && !(song.bpm >= 120 && song.bpm <= 135)) return false
      if (bpm === '136' && !(song.bpm >= 136)) return false
    }
    return matchesSearch(song.searchText, tokens)
  })
}

export function sortYoutubeSongs(songs: YoutubeSong[], key: YoutubeSort, dir: 'asc' | 'desc') {
  const sign = dir === 'asc' ? 1 : -1
  return [...songs].sort((a, b) => {
    if (key === 'rank') return (a.rank - b.rank) * sign
    if (key === 'bpm') return compareNullable(a.bpm, b.bpm) * sign
    if (key === 'year') return compareNullable(a.chartYear, b.chartYear) * sign
    return String(a[key] || '').localeCompare(String(b[key] || '')) * sign
  })
}

function compareNullable(a: number | null, b: number | null) {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  return a - b
}

function readSong(value: unknown): YoutubeSong | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const id = String(row.id || '').trim()
  const title = String(row.title || '').trim()
  if (!id || !title) return null
  const artist = String(row.artist || 'Unknown Artist')
  const chartYear = finiteOrNull(row.chartYear)
  return {
    id,
    rank: Number(row.rank) || 0,
    title,
    artist,
    decade: String(row.decade || ''),
    genre: String(row.genre || ''),
    bpm: finiteOrNull(row.bpm),
    key: row.key ? String(row.key) : null,
    durationSec: finiteOrNull(row.durationSec),
    top500: !!row.top500,
    crowdPleaser: !!row.crowdPleaser,
    chartYear,
    chartRank: finiteOrNull(row.chartRank),
    chartTier: String(row.chartTier || ''),
    youtubeQuery: String(row.youtubeQuery || `${title} ${artist}`).trim(),
    youtubeSearchUrl: safeYoutubeSearchUrl(String(row.youtubeSearchUrl || '')),
    searchText: `${title} ${artist} ${chartYear || ''} ${String(row.genre || '')} ${String(row.decade || '')} ${row.key ? String(row.key) : ''}`.toLowerCase(),
  }
}

function finiteOrNull(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
