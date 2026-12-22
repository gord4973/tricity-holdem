import { safeHttpUrl } from './cloud'
import { dbGetDriveIndex, dbGetHandle, dbPutDriveIndex, dbPutHandle } from './db'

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
export type DriveAudio = { id: string; name: string; path: string }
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

export function gdriveFolderUrl() {
  const saved = localStorage.getItem('deckcraft-gdrive-url')
  if (saved === null && localStorage.getItem('deckcraft-gdrive-folder') === null) return JUKEBOX_FOLDER.url
  return safeHttpUrl(saved || '') || ''
}

export function gdriveFolderId() {
  const saved = localStorage.getItem('deckcraft-gdrive-folder')
  if (saved === null) return JUKEBOX_FOLDER.id
  return saved.trim()
}

export function gdriveApiKey() {
  return (localStorage.getItem('deckcraft-gdrive-key') || '').trim()
}

export function gdriveClientId() {
  return (localStorage.getItem('deckcraft-gdrive-client') || '').trim()
}

export function gdriveAuthMode(): DriveAuthMode {
  const saved = localStorage.getItem('deckcraft-gdrive-mode')
  if (saved === 'oauth' || saved === 'key') return saved
  if (gdriveClientId() && !gdriveApiKey()) return 'oauth'
  return 'key'
}

export function gdriveCredentialsSaved() {
  return Boolean(gdriveApiKey() || gdriveClientId())
}

export function saveGdriveApiKey(key: string) {
  localStorage.setItem('deckcraft-gdrive-key', key.trim())
}

export function saveGdriveClientId(id: string) {
  localStorage.setItem('deckcraft-gdrive-client', id.trim())
}

export function saveGdriveAuthMode(mode: DriveAuthMode) {
  localStorage.setItem('deckcraft-gdrive-mode', mode)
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

export function saveGdriveFolder(input: string) {
  const parsed = parseDriveFolder(input)
  if (!parsed.id) {
    localStorage.setItem('deckcraft-gdrive-folder', '')
    localStorage.setItem('deckcraft-gdrive-url', '')
    return parsed
  }
  localStorage.setItem('deckcraft-gdrive-folder', parsed.id)
  localStorage.setItem('deckcraft-gdrive-url', parsed.url)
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
  report(`Found ${files.length} songs in ${state.foldersScanned} folders`, true)
  return files
}

export async function downloadDriveFile(fileId: string) {
  if (!ID_RE.test(fileId)) throw new Error('That Google Drive file id is not valid.')
  const response = await driveFetch(`/files/${encodeURIComponent(fileId)}`, {
    alt: 'media',
    supportsAllDrives: 'true',
  })
  if (!response.ok) throw new Error(await driveError(response, 'Google Drive could not stream this song'))
  return response.blob()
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
