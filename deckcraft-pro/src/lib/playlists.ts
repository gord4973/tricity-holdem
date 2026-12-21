export type PlaylistTrack = {
  key: string
  kind: 'youtube' | 'track'
  refId: string
  title: string
  artist: string
  bpm: number | null
  year: number | null
  decade: string
  genre: string
}

export type SavedPlaylist = {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  tracks: PlaylistTrack[]
}

export type PlaylistSort = 'custom' | 'title' | 'artist' | 'bpm' | 'year' | 'genre'

const KEY = 'deckcraft-playlists'
const BANK_KEY = 'deckcraft-playlist-bank'
const listeners = new Set<() => void>()
let revision = 0

export function playlistRevision() {
  return revision
}

export function subscribePlaylists(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function readPlaylists(): SavedPlaylist[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const data = JSON.parse(raw) as unknown
    return Array.isArray(data) ? data.map(readPlaylist).filter((item): item is SavedPlaylist => !!item) : []
  } catch {
    return []
  }
}

export function readPlaylistBank(): string[] {
  try {
    const raw = localStorage.getItem(BANK_KEY)
    const data = raw ? JSON.parse(raw) as unknown : []
    return Array.isArray(data) ? data.map((item) => String(item)).filter(Boolean).slice(0, 6) : []
  } catch {
    return []
  }
}

export function togglePlaylistBank(id: string) {
  const bank = readPlaylistBank()
  const next = bank.includes(id) ? bank.filter((item) => item !== id) : [...bank, id].slice(-6)
  localStorage.setItem(BANK_KEY, JSON.stringify(next))
  revision++
  for (const listener of listeners) listener()
  return next
}

export function createPlaylist(name: string) {
  const playlists = readPlaylists()
  const playlist: SavedPlaylist = {
    id: uid(),
    name: name.trim() || 'New playlist',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    tracks: [],
  }
  writePlaylists([playlist, ...playlists])
  return playlist
}

export function renamePlaylist(id: string, name: string) {
  update(id, (playlist) => {
    playlist.name = name.trim() || playlist.name
  })
}

export function duplicatePlaylist(id: string) {
  const source = readPlaylists().find((playlist) => playlist.id === id)
  if (!source) return null
  const copy: SavedPlaylist = {
    ...source,
    id: uid(),
    name: `${source.name} copy`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    tracks: source.tracks.map((track) => ({ ...track })),
  }
  writePlaylists([copy, ...readPlaylists()])
  return copy
}

export function deletePlaylist(id: string) {
  writePlaylists(readPlaylists().filter((playlist) => playlist.id !== id))
  const bank = readPlaylistBank().filter((item) => item !== id)
  localStorage.setItem(BANK_KEY, JSON.stringify(bank))
}

export function addPlaylistTrack(playlistId: string, track: PlaylistTrack) {
  update(playlistId, (playlist) => {
    if (playlist.tracks.some((item) => item.key === track.key)) return
    playlist.tracks.push(track)
  })
}

export function removePlaylistTrack(playlistId: string, key: string) {
  update(playlistId, (playlist) => {
    playlist.tracks = playlist.tracks.filter((track) => track.key !== key)
  })
}

export function movePlaylistTrack(playlistId: string, key: string, direction: -1 | 1) {
  update(playlistId, (playlist) => {
    const index = playlist.tracks.findIndex((track) => track.key === key)
    const next = index + direction
    if (index < 0 || next < 0 || next >= playlist.tracks.length) return
    const copy = [...playlist.tracks]
    const [item] = copy.splice(index, 1)
    copy.splice(next, 0, item)
    playlist.tracks = copy
  })
}

export function sortedPlaylistTracks(tracks: PlaylistTrack[], key: PlaylistSort, dir: 'asc' | 'desc') {
  if (key === 'custom') return tracks
  const sign = dir === 'asc' ? 1 : -1
  return [...tracks].sort((a, b) => {
    if (key === 'bpm') return compareNullable(a.bpm, b.bpm) * sign
    if (key === 'year') return compareNullable(a.year, b.year) * sign || a.decade.localeCompare(b.decade) * sign
    return String(a[key] || '').localeCompare(String(b[key] || '')) * sign
  })
}

export function exportPlaylists() {
  return JSON.stringify(readPlaylists(), null, 2)
}

export function importPlaylists(text: string) {
  const data = JSON.parse(text) as unknown
  const list = Array.isArray(data) ? data : []
  const playlists = list.map(readPlaylist).filter((item): item is SavedPlaylist => !!item)
  if (!playlists.length) throw new Error('No playlists found in that file.')
  writePlaylists(playlists)
  return playlists.length
}

export function youtubePlaylistTrack(song: { id: string; title: string; artist: string; bpm: number | null; chartYear: number | null; decade: string; genre: string }): PlaylistTrack {
  return {
    key: `youtube:${song.id}`,
    kind: 'youtube',
    refId: song.id,
    title: song.title,
    artist: song.artist,
    bpm: song.bpm,
    year: song.chartYear,
    decade: song.decade,
    genre: song.genre,
  }
}

export function libraryPlaylistTrack(track: { id: string; title: string; artist: string; bpm: number; album: string }): PlaylistTrack {
  return {
    key: `track:${track.id}`,
    kind: 'track',
    refId: track.id,
    title: track.title,
    artist: track.artist,
    bpm: track.bpm || null,
    year: null,
    decade: '',
    genre: track.album || '',
  }
}

function update(id: string, edit: (playlist: SavedPlaylist) => void) {
  const playlists = readPlaylists()
  const playlist = playlists.find((item) => item.id === id)
  if (!playlist) return
  edit(playlist)
  playlist.updatedAt = Date.now()
  writePlaylists(playlists)
}

function writePlaylists(playlists: SavedPlaylist[]) {
  localStorage.setItem(KEY, JSON.stringify(playlists))
  revision++
  for (const listener of listeners) listener()
}

function readPlaylist(value: unknown): SavedPlaylist | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const id = String(row.id || '').trim()
  const name = String(row.name || '').trim()
  if (!id || !name) return null
  const tracks = Array.isArray(row.tracks) ? row.tracks.map(readTrack).filter((item): item is PlaylistTrack => !!item) : []
  return {
    id,
    name,
    createdAt: Number(row.createdAt) || Date.now(),
    updatedAt: Number(row.updatedAt) || Date.now(),
    tracks,
  }
}

function readTrack(value: unknown): PlaylistTrack | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const kind = row.kind === 'youtube' ? 'youtube' : row.kind === 'track' ? 'track' : null
  const refId = String(row.refId || '').trim()
  const title = String(row.title || '').trim()
  if (!kind || !refId || !title) return null
  return {
    key: String(row.key || `${kind}:${refId}`),
    kind,
    refId,
    title,
    artist: String(row.artist || 'Unknown Artist'),
    bpm: finiteOrNull(row.bpm),
    year: finiteOrNull(row.year),
    decade: String(row.decade || ''),
    genre: String(row.genre || ''),
  }
}

function compareNullable(a: number | null, b: number | null) {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  return a - b
}

function finiteOrNull(value: unknown) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function uid() {
  return `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}
