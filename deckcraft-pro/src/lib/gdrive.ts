import { safeHttpUrl } from './cloud'
import { dbGetDriveIndex, dbGetGdriveSettings, dbGetHandle, dbPutDriveIndex, dbPutGdriveSettings, dbPutHandle } from './db'

const HANDLE_ID = 'gdrive-music-for-dj'
const AUDIO = /\.(mp3|wav|m4a|flac|ogg|aac)$/i
const AUDIO_MIME = /^(audio\/|application\/ogg$)/i
const DRIVE = 'https://www.googleapis.com/drive/v3'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const ID_RE = /^[a-zA-Z0-9_-]+$/
const MAX_TRACKS = 200000
const SCAN_CONCURRENCY = 3

export const JUKEBOX_FOLDER = {
  id: '12eNUjYXaRVde8MI0l-nAP_8Awv_s6m_E',
  name: 'Jukebox Music',
  url: 'https://drive.google.com/drive/folders/12eNUjYXaRVde8MI0l-nAP_8Awv_s6m_E',
} as const

export const DJ_FOLDER = {
  id: '1UdoJNxJ2QDV0kZUfQGHpcTaxOv2qxH-u',
  name: 'Music for DJ',
  url: 'https://drive.google.com/drive/folders/1UdoJNxJ2QDV0kZUfQGHpcTaxOv2qxH-u',
} as const

export const DRIVE_PRESETS = [JUKEBOX_FOLDER, DJ_FOLDER] as const

export type DriveAuthMode = 'key' | 'oauth'
export type DriveLinkedFile = { path: string; name: string; file: File }
export type DriveAudio = { id: string; name: string; path: string; duration?: number; bpm?: number; artist?: string; title?: string }
export type DriveMetadataTrack = { name?: string; path?: string; duration?: number; bpm?: number; artist?: string; title?: string }
export type DriveMetadataFile = {
  version?: number
  folderId?: string
  updatedAt?: string
  tracks: Record<string, DriveMetadataTrack>
}
export type DriveScanProgress = { foldersScanned: number; tracksFound: number; label: string }

type DriveFile = { id: string; name: string; mimeType: string }
type TokenResponse = { access_token?: string; expires_in?: number; error?: string }
type TokenClient = { requestAccessToken: (opts?: { prompt?: string }) => void }

let memoryToken = ''
let memoryTokenUntil = 0
let gisLoader: Promise<void> | null = null

export function folderPickerSupported() {
  return typeof window.showDirectoryPicker === 'function'
}

const KEY_STORE = 'deckcraft-gdrive-key'
const CLIENT_STORE = 'deckcraft-gdrive-client'
const FOLDER_STORE = 'deckcraft-gdrive-folder'
const URL_STORE = 'deckcraft-gdrive-url'
const MODE_STORE = 'deckcraft-gdrive-mode'
const ORIGIN_STORE = 'deckcraft-gdrive-key-origin'
const HOST_CONFIG_URL = '/api/host/dj-config'
const JUKEBOX_STREAM = '/api/jukebox/stream/'

/** null until the first stream probe; false after this session sees the route is absent. */
let jukeboxProxyAvailable: boolean | null = null

export type HostDriveConfig = {
  apiKey?: string
  folderId?: string
  source?: string
}

export type HostDriveApplyResult = {
  justApplied: boolean
  apiKey: string
  folderId: string
}

type GdriveMemory = {
  apiKey: string
  clientId: string
  folderId: string | null
  folderUrl: string | null
  mode: DriveAuthMode | null
}

let memory: GdriveMemory = readLocalSettings()
let restorePromise: Promise<void> | null = null
let writeChain = Promise.resolve()
let hostConfigCleared = false
let hostApplyPromise: Promise<HostDriveApplyResult> | null = null
let settingsRevision = 0
const settingsListeners = new Set<() => void>()

function readStore(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStore(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage can be blocked */
  }
}

function readLocalSettings(): GdriveMemory {
  const folder = readStore(FOLDER_STORE)
  const url = readStore(URL_STORE)
  const mode = readStore(MODE_STORE)
  return {
    apiKey: (readStore(KEY_STORE) || '').trim(),
    clientId: (readStore(CLIENT_STORE) || '').trim(),
    folderId: folder === null ? null : folder.trim(),
    folderUrl: url === null ? null : url,
    mode: mode === 'oauth' || mode === 'key' ? mode : null,
  }
}

function preferSaved(primary: string, fallback: string) {
  return primary.trim() || fallback.trim()
}

function queueSettingsWrite(clear?: { apiKey?: boolean; clientId?: boolean; folder?: boolean }) {
  const snapshot = {
    apiKey: memory.apiKey,
    clientId: memory.clientId,
    folderId: memory.folderId ?? '',
    folderUrl: memory.folderUrl ?? '',
    mode: memory.mode || '',
    clearKey: Boolean(clear?.apiKey),
    clearClient: Boolean(clear?.clientId),
    clearFolder: Boolean(clear?.folder),
  }
  writeChain = writeChain.then(async () => {
    const current = await dbGetGdriveSettings().catch(() => null)
    await dbPutGdriveSettings({
      id: 'credentials',
      apiKey: snapshot.clearKey ? '' : (snapshot.apiKey || current?.apiKey || ''),
      clientId: snapshot.clearClient ? '' : (snapshot.clientId || current?.clientId || ''),
      folderId: snapshot.clearFolder ? '' : (snapshot.folderId || current?.folderId || ''),
      folderUrl: snapshot.clearFolder ? '' : (snapshot.folderUrl || current?.folderUrl || ''),
      mode: snapshot.mode || current?.mode || '',
    })
  }).catch(() => undefined)
}

function syncLocalFromMemory() {
  if (memory.apiKey) writeStore(KEY_STORE, memory.apiKey)
  if (memory.clientId) writeStore(CLIENT_STORE, memory.clientId)
  if (memory.folderId) {
    writeStore(FOLDER_STORE, memory.folderId)
    if (memory.folderUrl) writeStore(URL_STORE, memory.folderUrl)
  }
  if (memory.mode) writeStore(MODE_STORE, memory.mode)
}

export function restoreGdriveSettings() {
  if (!restorePromise) {
    restorePromise = (async () => {
      const local = readLocalSettings()
      const stored = await dbGetGdriveSettings().catch(() => null)
      const latest = readLocalSettings()
      memory = {
        apiKey: preferSaved(latest.apiKey, preferSaved(memory.apiKey, preferSaved(local.apiKey, stored?.apiKey || ''))),
        clientId: preferSaved(latest.clientId, preferSaved(memory.clientId, preferSaved(local.clientId, stored?.clientId || ''))),
        folderId: latest.folderId ?? memory.folderId ?? (local.folderId !== null ? local.folderId : (stored?.folderId || null)),
        folderUrl: latest.folderUrl ?? memory.folderUrl ?? (local.folderUrl !== null ? local.folderUrl : (stored?.folderUrl || null)),
        mode: latest.mode || memory.mode || local.mode || (stored?.mode === 'oauth' || stored?.mode === 'key' ? stored.mode : null),
      }
      syncLocalFromMemory()
      if (memory.apiKey || memory.clientId || memory.folderId) queueSettingsWrite()
      await writeChain
    })().catch(() => undefined)
  }
  return restorePromise
}

export function flushGdriveSettings() {
  return writeChain
}

export function gdriveSettingsRevision() {
  return settingsRevision
}

export function subscribeGdriveSettings(listener: () => void) {
  settingsListeners.add(listener)
  return () => {
    settingsListeners.delete(listener)
  }
}

function emitGdriveSettings() {
  settingsRevision += 1
  for (const listener of settingsListeners) listener()
}

export function gdriveKeyFromHost() {
  return Boolean(gdriveApiKey()) && readStore(ORIGIN_STORE) === 'host'
}

function markKeyOrigin(origin: 'host' | 'manual' | '') {
  if (!origin) {
    try {
      localStorage.removeItem(ORIGIN_STORE)
    } catch {
      /* storage can be blocked */
    }
    return
  }
  writeStore(ORIGIN_STORE, origin)
}

function readInjectedDriveConfig(): HostDriveConfig | null {
  if (typeof window === 'undefined') return null
  const raw = (window as Window & { __DECKCRAFT_DRIVE_CONFIG__?: unknown }).__DECKCRAFT_DRIVE_CONFIG__
  if (!raw || typeof raw !== 'object') return null
  const row = raw as HostDriveConfig
  const apiKey = typeof row.apiKey === 'string' ? row.apiKey.trim() : ''
  const folderId = typeof row.folderId === 'string' ? row.folderId.trim() : ''
  if (!apiKey && !folderId) return null
  return { apiKey, folderId, source: typeof row.source === 'string' ? row.source : undefined }
}

function normalizeHostConfig(raw: unknown): HostDriveConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as HostDriveConfig
  const apiKey = typeof row.apiKey === 'string' ? row.apiKey.trim() : ''
  const folderId = typeof row.folderId === 'string' ? row.folderId.trim() : ''
  if (!apiKey) return null
  return {
    apiKey,
    folderId: folderId && ID_RE.test(folderId) ? folderId : undefined,
    source: typeof row.source === 'string' ? row.source : undefined,
  }
}

async function fetchHostDriveConfig(): Promise<HostDriveConfig | null> {
  try {
    const response = await fetch(HOST_CONFIG_URL, { credentials: 'same-origin', cache: 'no-store' })
    if (!response.ok) return null
    const data = await response.json() as unknown
    return normalizeHostConfig(data)
  } catch {
    return null
  }
}

function folderIsCustom() {
  const saved = memory.folderId ?? readStore(FOLDER_STORE)
  if (saved === null || saved === '') return false
  return saved !== JUKEBOX_FOLDER.id
}

function applyHostDriveConfig(config: HostDriveConfig): boolean {
  const apiKey = (config.apiKey || '').trim()
  if (!apiKey || hostConfigCleared) return false
  const savedKey = gdriveApiKey()
  const fromHost = readStore(ORIGIN_STORE) === 'host'
  const shouldWriteKey = !savedKey || (fromHost && savedKey !== apiKey)
  let changed = false
  if (shouldWriteKey) {
    memory.apiKey = apiKey
    writeStore(KEY_STORE, apiKey)
    markKeyOrigin('host')
    saveGdriveAuthMode('key')
    queueSettingsWrite()
    changed = true
  } else if (fromHost && savedKey === apiKey) {
    saveGdriveAuthMode('key')
  }
  const folderId = (config.folderId || '').trim()
  if (folderId && ID_RE.test(folderId) && !folderIsCustom()) {
    const url = DRIVE_PRESETS.find((preset) => preset.id === folderId)?.url || `https://drive.google.com/drive/folders/${folderId}`
    if (gdriveFolderId() !== folderId || (memory.folderId ?? readStore(FOLDER_STORE)) === null) {
      memory.folderId = folderId
      memory.folderUrl = url
      writeStore(FOLDER_STORE, folderId)
      writeStore(URL_STORE, url)
      queueSettingsWrite()
      changed = true
    }
  }
  if (changed) emitGdriveSettings()
  return shouldWriteKey
}

export function loadHostDriveConfig() {
  if (!hostApplyPromise) {
    hostApplyPromise = (async () => {
      await restoreGdriveSettings()
      if (hostConfigCleared) {
        return { justApplied: false, apiKey: gdriveApiKey(), folderId: gdriveFolderId() }
      }
      const remote = await fetchHostDriveConfig()
      const config = remote || normalizeHostConfig(readInjectedDriveConfig())
      const justApplied = config ? applyHostDriveConfig(config) : false
      if (justApplied) await flushGdriveSettings()
      return { justApplied, apiKey: gdriveApiKey(), folderId: gdriveFolderId() }
    })().catch(() => ({ justApplied: false, apiKey: gdriveApiKey(), folderId: gdriveFolderId() }))
  }
  return hostApplyPromise
}

export function gdriveFolderUrl() {
  const saved = memory.folderUrl ?? readStore(URL_STORE)
  const folder = memory.folderId ?? readStore(FOLDER_STORE)
  if (saved === null && folder === null) return JUKEBOX_FOLDER.url
  return safeHttpUrl(saved || '') || ''
}

export function gdriveFolderId() {
  const saved = memory.folderId ?? readStore(FOLDER_STORE)
  if (saved === null) return JUKEBOX_FOLDER.id
  return saved.trim()
}

export function gdriveApiKey() {
  const local = (readStore(KEY_STORE) || '').trim()
  if (local) {
    memory.apiKey = local
    return local
  }
  if (memory.apiKey) {
    writeStore(KEY_STORE, memory.apiKey)
    return memory.apiKey
  }
  return ''
}

export function gdriveClientId() {
  const local = (readStore(CLIENT_STORE) || '').trim()
  if (local) {
    memory.clientId = local
    return local
  }
  if (memory.clientId) {
    writeStore(CLIENT_STORE, memory.clientId)
    return memory.clientId
  }
  return ''
}

export function gdriveAuthMode(): DriveAuthMode {
  const saved = readStore(MODE_STORE) || memory.mode
  if (saved === 'oauth' || saved === 'key') return saved
  if (gdriveClientId() && !gdriveApiKey()) return 'oauth'
  return 'key'
}

export function gdriveCredentialsSaved() {
  return Boolean(gdriveApiKey() || gdriveClientId())
}

export function saveGdriveApiKey(key: string, options?: { clear?: boolean }) {
  const next = key.trim()
  if (!next && !options?.clear) return gdriveApiKey()
  const previous = memory.apiKey
  memory.apiKey = next
  writeStore(KEY_STORE, next)
  if (!next && options?.clear) markKeyOrigin('')
  else if (next && next !== previous && readStore(ORIGIN_STORE) === 'host') markKeyOrigin('manual')
  else if (next && readStore(ORIGIN_STORE) !== 'host') markKeyOrigin('manual')
  queueSettingsWrite(options?.clear ? { apiKey: true } : undefined)
  emitGdriveSettings()
  return next
}

export function saveGdriveClientId(id: string, options?: { clear?: boolean }) {
  const next = id.trim()
  if (!next && !options?.clear) return gdriveClientId()
  memory.clientId = next
  writeStore(CLIENT_STORE, next)
  queueSettingsWrite(options?.clear ? { clientId: true } : undefined)
  return next
}

export function saveGdriveAuthMode(mode: DriveAuthMode) {
  memory.mode = mode
  writeStore(MODE_STORE, mode)
  queueSettingsWrite()
}

export function clearGdriveCredentials() {
  hostConfigCleared = true
  saveGdriveApiKey('', { clear: true })
  saveGdriveClientId('', { clear: true })
}

export function parseDriveFolder(input: string) {
  const raw = input.trim()
  if (!raw) return { id: '', url: '' }
  const safe = safeHttpUrl(raw)
  if (safe) {
    const url = new URL(safe)
    const host = url.hostname.toLowerCase()
    if (!host.includes('drive.google.com') && !host.includes('docs.google.com')) {
      throw new Error('Use a Google Drive folder link.')
    }
    const fromPath = url.pathname.match(/\/folders\/([a-zA-Z0-9_-]+)/)
    const id = fromPath?.[1] || url.searchParams.get('id') || ''
    if (!id) throw new Error('That Google Drive link has no folder id.')
    return { id, url: safe }
  }
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(raw)) throw new Error('Paste a Google Drive folder link or folder id.')
  return { id: raw, url: `https://drive.google.com/drive/folders/${raw}` }
}

export function saveGdriveFolder(input: string, options?: { clear?: boolean }) {
  const parsed = parseDriveFolder(input)
  if (!parsed.id) {
    if (!options?.clear) {
      return { id: gdriveFolderId(), url: gdriveOpenUrl() }
    }
    memory.folderId = ''
    memory.folderUrl = ''
    writeStore(FOLDER_STORE, '')
    writeStore(URL_STORE, '')
    queueSettingsWrite({ folder: true })
    return parsed
  }
  memory.folderId = parsed.id
  memory.folderUrl = parsed.url
  writeStore(FOLDER_STORE, parsed.id)
  writeStore(URL_STORE, parsed.url)
  queueSettingsWrite()
  return parsed
}

export function gdriveOpenUrl() {
  const saved = gdriveFolderUrl()
  if (saved) return saved
  const id = gdriveFolderId()
  return id ? `https://drive.google.com/drive/folders/${id}` : ''
}

export function gdriveFolderLabel(folderId = gdriveFolderId()) {
  return DRIVE_PRESETS.find((preset) => preset.id === folderId)?.name || 'Google Drive folder'
}

export async function readDriveIndex(folderId = gdriveFolderId()) {
  if (!folderId) return null
  return dbGetDriveIndex(folderId)
}

export async function writeDriveIndex(folderId: string, tracks: DriveAudio[]) {
  await dbPutDriveIndex({ folderId, scannedAt: Date.now(), tracks })
}

export async function linkedGdriveFolderName() {
  const saved = await dbGetHandle(HANDLE_ID)
  return saved?.name || ''
}

export async function linkGdriveFolder() {
  if (!window.showDirectoryPicker) throw new Error('Folder linking needs Chrome or Edge with Google Drive for Desktop.')
  const handle = await window.showDirectoryPicker({ id: 'gdrive-music-for-dj', mode: 'read' })
  await dbPutHandle({ id: HANDLE_ID, handle, name: handle.name })
  return handle.name
}

export async function reconnectGdriveFolder() {
  const saved = await dbGetHandle(HANDLE_ID)
  if (!saved) throw new Error('Link a local Google Drive folder first.')
  const permission = await saved.handle.requestPermission({ mode: 'read' })
  if (permission !== 'granted') throw new Error('Google Drive folder access was not granted.')
  return saved
}

export async function scanGdriveFolder(onProgress?: (label: string) => void): Promise<DriveLinkedFile[]> {
  const saved = await reconnectGdriveFolder()
  const files: DriveLinkedFile[] = []
  await walk(saved.handle, '', files, onProgress)
  return files
}

export async function fileFromGdriveFolder(relPath: string): Promise<File> {
  const saved = await dbGetHandle(HANDLE_ID)
  if (!saved) throw new Error('Reconnect the local Google Drive folder in the library.')
  const permission = saved.handle.queryPermission
    ? await saved.handle.queryPermission({ mode: 'read' })
    : 'granted'
  if (permission !== 'granted') {
    const next = await saved.handle.requestPermission({ mode: 'read' })
    if (next !== 'granted') throw new Error('Reconnect the local Google Drive folder in the library.')
  }
  const parts = relPath.split('/').filter(Boolean)
  if (!parts.length || parts.some((part) => part === '..')) throw new Error('That Google Drive path is not valid.')
  let dir = saved.handle
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1])
  return fileHandle.getFile()
}

export function drivePathFallback(relPath: string) {
  const parts = relPath.split('/').filter(Boolean)
  const file = parts[parts.length - 1] || relPath
  const title = file.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled'
  const album = parts.length >= 2 ? parts[parts.length - 2] : gdriveFolderLabel()
  const artist = parts.length >= 3 ? parts[parts.length - 3] : 'Unknown Artist'
  return { title, artist, album }
}

export async function ensureDriveAccess() {
  await restoreGdriveSettings()
  if (gdriveAuthMode() === 'oauth') {
    await requestDriveToken(false)
    return
  }
  if (!gdriveApiKey()) throw new Error('Add a Google API key, or switch to Google sign-in for a private folder.')
}

export async function listDriveMusic(
  onProgress?: (progress: DriveScanProgress) => void,
  signal?: AbortSignal,
): Promise<DriveAudio[]> {
  await restoreGdriveSettings()
  const folderId = gdriveFolderId()
  if (!folderId) throw new Error('Save a Google Drive folder link or folder id first.')
  if (!ID_RE.test(folderId)) throw new Error('That Google Drive folder id is not valid.')
  await ensureDriveAccess()
  const files: DriveAudio[] = []
  const state = { foldersScanned: 0, tracksFound: 0, lastEmit: 0 }
  const report = (label: string, force = false) => {
    const now = Date.now()
    if (!force && now - state.lastEmit < 120) return
    state.lastEmit = now
    onProgress?.({ foldersScanned: state.foldersScanned, tracksFound: state.tracksFound, label })
  }
  report(`Scanning ${gdriveFolderLabel(folderId)}`, true)
  await walkDrive(folderId, '', files, state, report, signal)
  throwIfAborted(signal)
  const previous = await readDriveIndex(folderId)
  if (previous?.tracks.length) mergeDriveAudio(files, previous.tracks)
  const metadata = await loadDriveMetadata(folderId, signal)
  if (metadata) {
    const matched = mergeDriveMetadata(files, metadata)
    report(`Loaded Time and BPM for ${matched} songs from deckcraft-metadata.json`, true)
  }
  report(`Found ${files.length} songs in ${state.foldersScanned} folders`, true)
  return files
}

let hostMetadataMissing = false

export async function loadDriveMetadata(folderId = gdriveFolderId(), signal?: AbortSignal) {
  await restoreGdriveSettings()
  if (!folderId || !ID_RE.test(folderId)) return null
  try {
    const hosted = await loadHostDriveMetadata(folderId, signal)
    if (hosted) return hosted
    await ensureDriveAccess()
    // Metadata stays off /api/jukebox/stream. That route is audio-only and returns 503 for JSON.
    let fileId = await findDriveMetadataId(folderId, signal)
    if (!fileId) {
      await waitForDrive(400, signal)
      fileId = await findDriveMetadataId(folderId, signal)
    }
    if (!fileId) return null
    const fromApi = await readDriveMetadataMedia(fileId, signal)
    if (fromApi) return fromApi
    return await readUserContentMetadata(fileId, signal)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    return null
  }
}

async function loadHostDriveMetadata(folderId: string, signal?: AbortSignal) {
  if (hostMetadataMissing || typeof fetch !== 'function') return null
  try {
    const response = await fetch(`/api/host/dj-metadata?folderId=${encodeURIComponent(folderId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
    const type = (response.headers.get('content-type') || '').toLowerCase()
    if (response.status === 404 || type.includes('text/html')) {
      hostMetadataMissing = true
      return null
    }
    if (!response.ok) return null
    return await readMetadataResponse(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    return null
  }
}

async function readDriveMetadataMedia(fileId: string, signal?: AbortSignal) {
  let response = await driveFetch(`/files/${encodeURIComponent(fileId)}`, {
    alt: 'media',
    supportsAllDrives: 'true',
  }, signal)
  if (!response.ok && driveRetryable(response.status)) {
    await waitForDrive(700, signal)
    response = await driveFetch(`/files/${encodeURIComponent(fileId)}`, {
      alt: 'media',
      supportsAllDrives: 'true',
    }, signal)
  }
  if (!response.ok) return null
  return readMetadataResponse(response)
}

async function readUserContentMetadata(fileId: string, signal?: AbortSignal) {
  const url = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`
  const response = await fetch(url, { signal, cache: 'no-store' })
  if (!response.ok) return null
  return readMetadataResponse(response)
}

async function readMetadataResponse(response: Response) {
  const text = await response.text()
  const trimmed = text.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    return parseDriveMetadata(JSON.parse(trimmed) as unknown)
  } catch {
    return null
  }
}

function driveRetryable(status: number) {
  return status === 403 || status === 429 || status === 500 || status === 503
}

function waitForDrive(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Google Drive scan cancelled.', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(new DOMException('Google Drive scan cancelled.', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export function mergeDriveMetadata(files: DriveAudio[], metadata: DriveMetadataFile) {
  const byPath = new Map<string, DriveMetadataTrack>()
  const byName = new Map<string, DriveMetadataTrack>()
  for (const entry of Object.values(metadata.tracks || {})) {
    if (entry.path) byPath.set(normalizeDrivePath(entry.path), entry)
    if (entry.name) {
      byName.set(entry.name.toLowerCase(), entry)
      byName.set(driveNameStem(entry.name), entry)
    }
    if (entry.title) byName.set(entry.title.toLowerCase(), entry)
  }
  let matched = 0
  for (const file of files) {
    const entry = metadata.tracks[file.id]
      || byPath.get(normalizeDrivePath(file.path))
      || byName.get(file.name.toLowerCase())
      || byName.get(driveNameStem(file.name))
    if (!entry) continue
    applyDriveMetadata(file, entry)
    matched += 1
  }
  return matched
}

export async function applyDriveMetadataToIndex(folderId = gdriveFolderId(), signal?: AbortSignal) {
  const index = await readDriveIndex(folderId)
  if (!index?.tracks.length) return index
  const metadata = await loadDriveMetadata(folderId, signal)
  if (!metadata) return index
  mergeDriveMetadata(index.tracks, metadata)
  await writeDriveIndex(folderId, index.tracks)
  return index
}

function mergeDriveAudio(files: DriveAudio[], previous: DriveAudio[]) {
  const byId = new Map(previous.map((item) => [item.id, item]))
  for (const file of files) {
    const prior = byId.get(file.id)
    if (!prior) continue
    if (!file.duration && prior.duration) file.duration = prior.duration
    if (!file.bpm && prior.bpm) file.bpm = prior.bpm
    if (!file.title && prior.title) file.title = prior.title
    if (!file.artist && prior.artist) file.artist = prior.artist
  }
}

function applyDriveMetadata(file: DriveAudio, entry: DriveMetadataTrack) {
  const duration = metadataNumber(entry.duration)
  const bpm = metadataNumber(entry.bpm)
  if (duration) file.duration = duration
  if (bpm) file.bpm = bpm
  if (entry.title) file.title = entry.title
  if (entry.artist) file.artist = entry.artist
  if (entry.name && !file.name) file.name = entry.name
  if (entry.path) file.path = entry.path
}

function metadataNumber(value: unknown) {
  const next = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(next) && next > 0 ? next : 0
}

function driveNameStem(name: string) {
  return name.replace(/\.[^.]+$/, '').toLowerCase()
}

function parseDriveMetadata(data: unknown): DriveMetadataFile | null {
  if (!data || typeof data !== 'object') return null
  const row = data as Record<string, unknown>
  const tracks = row.tracks
  if (!tracks || typeof tracks !== 'object' || Array.isArray(tracks)) return null
  return {
    version: typeof row.version === 'number' ? row.version : undefined,
    folderId: typeof row.folderId === 'string' ? row.folderId : undefined,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : undefined,
    tracks: tracks as Record<string, DriveMetadataTrack>,
  }
}

function normalizeDrivePath(path: string) {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()
}

async function findDriveMetadataId(folderId: string, signal?: AbortSignal) {
  const response = await driveFetch('/files', {
    q: `'${folderId}' in parents and name = 'deckcraft-metadata.json' and trashed = false`,
    fields: 'files(id, name, modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '20',
    spaces: 'drive',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  }, signal)
  if (!response.ok) return ''
  const text = await response.text()
  if (!text.trim().startsWith('{')) return ''
  let data: { files?: { id: string; name: string; modifiedTime?: string }[] }
  try {
    data = JSON.parse(text) as { files?: { id: string; name: string; modifiedTime?: string }[] }
  } catch {
    return ''
  }
  const files = (data.files || [])
    .filter((file) => file.name === 'deckcraft-metadata.json' && ID_RE.test(file.id))
    .sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')))
  return files[0]?.id || ''
}

export function driveFileIdFromUrl(input: string) {
  try {
    const url = new URL(input)
    const host = url.hostname.toLowerCase()
    if (!host.includes('drive.google.com') && !host.includes('docs.google.com') && !host.includes('drive.usercontent.google.com')) return ''
    const file = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/)
    const id = file?.[1] || url.searchParams.get('id') || ''
    return ID_RE.test(id) ? id : ''
  } catch {
    return ''
  }
}

export function jukeboxStreamPath(fileId: string) {
  return `${JUKEBOX_STREAM}${encodeURIComponent(fileId)}`
}

export async function downloadDriveFile(fileId: string) {
  await restoreGdriveSettings()
  if (!ID_RE.test(fileId)) throw new Error('That Google Drive file id is not valid.')
  const proxied = await downloadJukeboxAudio(fileId)
  if (proxied) return proxied
  try {
    const response = await driveFetch(`/files/${encodeURIComponent(fileId)}`, {
      alt: 'media',
      supportsAllDrives: 'true',
    })
    if (!response.ok) throw new Error(await driveError(response, 'Google Drive could not stream this song'))
    const blob = await response.blob()
    if (!blob.size || await blobLooksLikePage(blob)) {
      throw new Error('Google Drive returned a page instead of audio.')
    }
    return blob
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    const detail = error instanceof Error ? error.message : 'Google Drive could not stream this song.'
    throw new Error(driveStreamFailure(detail))
  }
}

async function downloadJukeboxAudio(fileId: string) {
  if (jukeboxProxyAvailable === false || typeof fetch !== 'function') return null
  let response: Response
  try {
    response = await fetch(jukeboxStreamPath(fileId), { credentials: 'same-origin', cache: 'no-store' })
  } catch {
    return null
  }
  const type = (response.headers.get('content-type') || '').toLowerCase()
  if (response.status === 404 || type.includes('text/html')) {
    jukeboxProxyAvailable = false
    return null
  }
  if (response.status !== 200 && response.status !== 206) return null
  if (type.includes('json') || type.startsWith('text/')) return null
  const blob = await response.blob()
  if (!blob.size || await blobLooksLikePage(blob)) {
    if (!type.startsWith('audio/') && type !== 'application/ogg' && type !== 'application/octet-stream') {
      jukeboxProxyAvailable = false
    }
    return null
  }
  jukeboxProxyAvailable = true
  return blob
}

async function blobLooksLikePage(blob: Blob) {
  const head = new Uint8Array(await blob.slice(0, 24).arrayBuffer())
  const prefix = String.fromCharCode(...head).trimStart().toLowerCase()
  return prefix.startsWith('<!doctype') || prefix.startsWith('<html') || prefix.startsWith('{')
}

function driveStreamFailure(detail: string) {
  if (/club audio stream|direct Google Drive download also failed/i.test(detail)) return detail
  if (jukeboxProxyAvailable === false) {
    return `${detail} The club audio stream is not on this site, and the direct Google Drive download also failed.`
  }
  return `${detail} The club audio stream did not return this song, and the direct Google Drive download also failed.`
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Google Drive scan cancelled.', 'AbortError')
}

function isAudioFile(file: DriveFile) {
  if (file.mimeType === FOLDER_MIME) return false
  return AUDIO.test(file.name) || AUDIO_MIME.test(file.mimeType)
}

async function walk(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  out: DriveLinkedFile[],
  onProgress?: (label: string) => void,
) {
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'directory') {
      await walk(handle as FileSystemDirectoryHandle, `${prefix}${name}/`, out, onProgress)
      continue
    }
    if (!AUDIO.test(name)) continue
    const file = await (handle as FileSystemFileHandle).getFile()
    const path = `${prefix}${name}`
    out.push({ path, name, file })
    onProgress?.(`Found ${path}`)
    if (out.length > MAX_TRACKS) throw new Error('Stopped after 200000 Google Drive songs.')
  }
}

async function walkDrive(
  folderId: string,
  prefix: string,
  out: DriveAudio[],
  state: { foldersScanned: number; tracksFound: number; lastEmit: number },
  report: (label: string, force?: boolean) => void,
  signal?: AbortSignal,
) {
  throwIfAborted(signal)
  const children: { id: string; name: string }[] = []
  let pageToken = ''
  do {
    throwIfAborted(signal)
    const page = await listDrivePage(folderId, pageToken, signal)
    for (const file of page.files) {
      if (!ID_RE.test(file.id)) continue
      if (file.mimeType === FOLDER_MIME) {
        children.push({ id: file.id, name: file.name })
        continue
      }
      if (!isAudioFile(file)) continue
      const path = `${prefix}${file.name}`
      out.push({ id: file.id, name: file.name, path })
      state.tracksFound = out.length
      report(`Found ${path}`)
      if (out.length > MAX_TRACKS) throw new Error('Stopped after 200000 Google Drive songs.')
    }
    pageToken = page.nextPageToken
  } while (pageToken)

  state.foldersScanned += 1
  report(`Scanned ${state.foldersScanned} folders`, true)

  let next = 0
  async function worker() {
    while (next < children.length) {
      throwIfAborted(signal)
      const child = children[next]
      next += 1
      await walkDrive(child.id, `${prefix}${child.name}/`, out, state, report, signal)
    }
  }
  const workers = Math.min(SCAN_CONCURRENCY, children.length)
  if (workers) await Promise.all(Array.from({ length: workers }, () => worker()))
}

async function listDrivePage(folderId: string, pageToken: string, signal?: AbortSignal) {
  const response = await driveFetch('/files', {
    q: `'${folderId}' in parents and trashed = false`,
    fields: 'nextPageToken, files(id, name, mimeType)',
    pageSize: '1000',
    spaces: 'drive',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    ...(pageToken ? { pageToken } : {}),
  }, signal)
  const data = await response.json() as {
    nextPageToken?: string
    files?: DriveFile[]
    error?: { message?: string }
  }
  if (!response.ok) throw new Error(data.error?.message || `Google Drive listing failed (${response.status}).`)
  return { files: data.files || [], nextPageToken: data.nextPageToken || '' }
}

async function driveFetch(path: string, params: Record<string, string>, signal?: AbortSignal) {
  const auth = await driveRequestAuth()
  const query = new URLSearchParams(params)
  if (auth.key) query.set('key', auth.key)
  const response = await fetch(`${DRIVE}${path}?${query.toString()}`, { headers: auth.headers, signal })
  if (response.status === 401 && gdriveAuthMode() === 'oauth') {
    clearDriveToken()
    const retryAuth = await driveRequestAuth(true)
    const retryQuery = new URLSearchParams(params)
    return fetch(`${DRIVE}${path}?${retryQuery.toString()}`, { headers: retryAuth.headers, signal })
  }
  return response
}

async function driveRequestAuth(force = false): Promise<{ headers: HeadersInit; key: string }> {
  if (gdriveAuthMode() === 'oauth') {
    const token = await requestDriveToken(force)
    return { headers: { Authorization: `Bearer ${token}` }, key: '' }
  }
  const key = gdriveApiKey()
  if (!key) throw new Error('Add a Google API key to read a link-shared Drive folder.')
  return { headers: {}, key }
}

async function driveError(response: Response, fallback: string) {
  try {
    const data = await response.clone().json() as { error?: { message?: string } }
    if (data.error?.message) return data.error.message
  } catch {
    /* media errors are often plain text */
  }
  return `${fallback} (${response.status}).`
}

function clearDriveToken() {
  memoryToken = ''
  memoryTokenUntil = 0
  sessionStorage.removeItem('deckcraft-gdrive-token')
  sessionStorage.removeItem('deckcraft-gdrive-token-until')
}

async function requestDriveToken(force: boolean) {
  const clientId = gdriveClientId()
  if (!clientId) throw new Error('Add a Google OAuth client ID to open a private Drive folder.')
  if (!force) {
    const cached = memoryToken || sessionStorage.getItem('deckcraft-gdrive-token') || ''
    const until = memoryTokenUntil || Number(sessionStorage.getItem('deckcraft-gdrive-token-until') || 0)
    if (cached && until > Date.now() + 30000) {
      memoryToken = cached
      memoryTokenUntil = until
      return cached
    }
  }
  await loadGis()
  const google = window.google
  if (!google?.accounts?.oauth2) throw new Error('Google sign-in did not load. Check the network and try again.')
  const token = await new Promise<string>((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/drive.readonly',
      callback: (response: TokenResponse) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error || 'Google sign-in was cancelled.'))
          return
        }
        const ttl = Math.max(60, Number(response.expires_in || 3600) - 60) * 1000
        memoryToken = response.access_token
        memoryTokenUntil = Date.now() + ttl
        sessionStorage.setItem('deckcraft-gdrive-token', memoryToken)
        sessionStorage.setItem('deckcraft-gdrive-token-until', String(memoryTokenUntil))
        resolve(memoryToken)
      },
    })
    client.requestAccessToken({ prompt: force ? 'consent' : '' })
  })
  return token
}

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  if (gisLoader) return gisLoader
  gisLoader = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-deckcraft-gis]')
    if (existing) {
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () => reject(new Error('Google sign-in did not load.')))
      return
    }
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.dataset.deckcraftGis = '1'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Google sign-in did not load.'))
    document.head.appendChild(script)
  })
  return gisLoader
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (response: TokenResponse) => void
          }) => TokenClient
        }
      }
    }
  }
}
