import type { CueSlots, TrackSource } from '../audio/types'
import { emptyCues } from '../audio/types'

export type TrackRecord = {
  id: string
  title: string
  artist: string
  album: string
  bpm: number
  key: string
  duration: number
  source: TrackSource
  url: string
  gridOffset: number
  cues: CueSlots
  mainCue: number
  crateId: string
  hue: number
  blob?: Blob
  relPath?: string
  graphId?: string
  addedAt: number
}

export type CrateRecord = { id: string; name: string }
export type RecordingRecord = {
  id: string
  name: string
  createdAt: number
  duration: number
  mime: string
  blob: Blob
  bytes: number
}
export type SampleRecord = {
  slot: number
  name: string
  blob: Blob
  bpm: number
  loop: boolean
  inSec?: number | null
  outSec?: number | null
  cleared?: boolean
  youtube?: { videoId: string; inSec: number; outSec: number } | null
}

const DB_NAME = 'deckcraft-pro'
const DB_VERSION = 5

export type DriveIndexRecord = {
  folderId: string
  scannedAt: number
  tracks: { id: string; name: string; path: string; duration?: number; bpm?: number; artist?: string; title?: string }[]
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('crates')) db.createObjectStore('crates', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('recordings')) db.createObjectStore('recordings', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('samples')) db.createObjectStore('samples', { keyPath: 'slot' })
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('youtubeLinks')) db.createObjectStore('youtubeLinks', { keyPath: 'songId' })
      if (!db.objectStoreNames.contains('driveIndex')) db.createObjectStore('driveIndex', { keyPath: 'folderId' })
      if (!db.objectStoreNames.contains('gdriveSettings')) db.createObjectStore('gdriveSettings', { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function txDone(tx: IDBTransaction) {
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export async function dbAllTracks(): Promise<TrackRecord[]> {
  const db = await openDb()
  const tx = db.transaction('tracks', 'readonly')
  const rows = await requestToPromise(tx.objectStore('tracks').getAll())
  return (rows as TrackRecord[]).map(normalizeTrack)
}

export async function dbPutTrack(track: TrackRecord) {
  const db = await openDb()
  const tx = db.transaction('tracks', 'readwrite')
  tx.objectStore('tracks').put(normalizeTrack(track))
  await txDone(tx)
}

export async function dbPutTracks(tracks: TrackRecord[]) {
  if (!tracks.length) return
  const db = await openDb()
  const tx = db.transaction('tracks', 'readwrite')
  const store = tx.objectStore('tracks')
  for (const track of tracks) store.put(normalizeTrack(track))
  await txDone(tx)
}

export async function dbDeleteTracks(ids: string[]) {
  if (!ids.length) return
  const db = await openDb()
  const tx = db.transaction('tracks', 'readwrite')
  const store = tx.objectStore('tracks')
  for (const id of ids) store.delete(id)
  await txDone(tx)
}

export async function dbGetDriveIndex(folderId: string): Promise<DriveIndexRecord | null> {
  const db = await openDb()
  if (!db.objectStoreNames.contains('driveIndex')) return null
  const tx = db.transaction('driveIndex', 'readonly')
  const row = await requestToPromise(tx.objectStore('driveIndex').get(folderId))
  return (row as DriveIndexRecord | undefined) || null
}

export async function dbPutDriveIndex(record: DriveIndexRecord) {
  const db = await openDb()
  const tx = db.transaction('driveIndex', 'readwrite')
  tx.objectStore('driveIndex').put(record)
  await txDone(tx)
}

export type GdriveSettingsRecord = {
  id: 'credentials'
  apiKey: string
  clientId: string
  folderId: string
  folderUrl: string
  mode: string
}

export async function dbGetGdriveSettings(): Promise<GdriveSettingsRecord | null> {
  const db = await openDb()
  if (!db.objectStoreNames.contains('gdriveSettings')) return null
  const tx = db.transaction('gdriveSettings', 'readonly')
  const row = await requestToPromise(tx.objectStore('gdriveSettings').get('credentials'))
  return (row as GdriveSettingsRecord | undefined) || null
}

export async function dbPutGdriveSettings(record: GdriveSettingsRecord) {
  const db = await openDb()
  const tx = db.transaction('gdriveSettings', 'readwrite')
  tx.objectStore('gdriveSettings').put(record)
  await txDone(tx)
}

export async function dbDeleteTrack(id: string) {
  const db = await openDb()
  const tx = db.transaction('tracks', 'readwrite')
  tx.objectStore('tracks').delete(id)
  await txDone(tx)
}

export async function dbAllCrates(): Promise<CrateRecord[]> {
  const db = await openDb()
  const tx = db.transaction('crates', 'readonly')
  return requestToPromise(tx.objectStore('crates').getAll()) as Promise<CrateRecord[]>
}

export async function dbPutCrate(crate: CrateRecord) {
  const db = await openDb()
  const tx = db.transaction('crates', 'readwrite')
  tx.objectStore('crates').put(crate)
  await txDone(tx)
}

export async function dbAllRecordings(): Promise<RecordingRecord[]> {
  const db = await openDb()
  const tx = db.transaction('recordings', 'readonly')
  const rows = (await requestToPromise(tx.objectStore('recordings').getAll())) as RecordingRecord[]
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

export async function dbPutRecording(recording: RecordingRecord) {
  const db = await openDb()
  const tx = db.transaction('recordings', 'readwrite')
  tx.objectStore('recordings').put(recording)
  await txDone(tx)
}

export async function dbDeleteRecording(id: string) {
  const db = await openDb()
  const tx = db.transaction('recordings', 'readwrite')
  tx.objectStore('recordings').delete(id)
  await txDone(tx)
}

export async function dbAllSamples(): Promise<SampleRecord[]> {
  const db = await openDb()
  const tx = db.transaction('samples', 'readonly')
  return requestToPromise(tx.objectStore('samples').getAll()) as Promise<SampleRecord[]>
}

export async function dbPutSample(sample: SampleRecord) {
  const db = await openDb()
  const tx = db.transaction('samples', 'readwrite')
  tx.objectStore('samples').put(sample)
  await txDone(tx)
}

export type HandleRecord = { id: string; handle: FileSystemDirectoryHandle; name: string }
export type YoutubeLinkRecord = { songId: string; name: string; blob: Blob; addedAt: number }

export async function dbGetYoutubeLink(songId: string): Promise<YoutubeLinkRecord | null> {
  const db = await openDb()
  if (!db.objectStoreNames.contains('youtubeLinks')) return null
  const tx = db.transaction('youtubeLinks', 'readonly')
  const row = await requestToPromise(tx.objectStore('youtubeLinks').get(songId))
  return (row as YoutubeLinkRecord | undefined) || null
}

export async function dbPutYoutubeLink(record: YoutubeLinkRecord) {
  const db = await openDb()
  const tx = db.transaction('youtubeLinks', 'readwrite')
  tx.objectStore('youtubeLinks').put(record)
  await txDone(tx)
}

export async function dbYoutubeLinkIds(): Promise<string[]> {
  const db = await openDb()
  if (!db.objectStoreNames.contains('youtubeLinks')) return []
  const tx = db.transaction('youtubeLinks', 'readonly')
  const keys = await requestToPromise(tx.objectStore('youtubeLinks').getAllKeys())
  return keys.map((key) => String(key))
}

export async function dbGetHandle(id: string): Promise<HandleRecord | null> {
  const db = await openDb()
  if (!db.objectStoreNames.contains('handles')) return null
  const tx = db.transaction('handles', 'readonly')
  const row = await requestToPromise(tx.objectStore('handles').get(id))
  return (row as HandleRecord | undefined) || null
}

export async function dbPutHandle(record: HandleRecord) {
  const db = await openDb()
  const tx = db.transaction('handles', 'readwrite')
  tx.objectStore('handles').put(record)
  await txDone(tx)
}

export async function dbDeleteSample(slot: number) {
  const db = await openDb()
  const tx = db.transaction('samples', 'readwrite')
  tx.objectStore('samples').delete(slot)
  await txDone(tx)
}

function normalizeTrack(track: TrackRecord): TrackRecord {
  const cues = emptyCues()
  for (let i = 0; i < 8; i++) cues[i] = track.cues?.[i] ?? null
  return {
    ...track,
    artist: track.artist || 'Unknown Artist',
    album: track.album || 'Single',
    url: track.url || '',
    key: track.key || '—',
    cues,
    mainCue: track.mainCue || 0,
    crateId: track.crateId || 'local',
    hue: track.hue ?? 190,
    gridOffset: track.gridOffset || 0,
    relPath: track.relPath || '',
    graphId: track.graphId || '',
  }
}
