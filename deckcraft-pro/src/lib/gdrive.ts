import { safeHttpUrl } from './cloud'
import { dbGetHandle, dbPutHandle } from './db'

const HANDLE_ID = 'gdrive-music-for-dj'
const AUDIO = /\.(mp3|wav|m4a|flac|ogg|aac)$/i
const DRIVE = 'https://www.googleapis.com/drive/v3'

export type DriveLinkedFile = { path: string; name: string; file: File }
export type DriveAudio = { id: string; name: string; path: string }

export function folderPickerSupported() {
  return typeof window.showDirectoryPicker === 'function'
}

export function gdriveFolderUrl() {
  return safeHttpUrl(localStorage.getItem('deckcraft-gdrive-url') || '') || ''
}

export function gdriveFolderId() {
  return (localStorage.getItem('deckcraft-gdrive-folder') || '').trim()
}

export function gdriveApiKey() {
  return (localStorage.getItem('deckcraft-gdrive-key') || '').trim()
}

export function gdriveClientId() {
  return (localStorage.getItem('deckcraft-gdrive-client') || '').trim()
}

export function saveGdriveApiKey(key: string) {
  localStorage.setItem('deckcraft-gdrive-key', key.trim())
}

export function saveGdriveClientId(id: string) {
  localStorage.setItem('deckcraft-gdrive-client', id.trim())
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
    localStorage.removeItem('deckcraft-gdrive-folder')
    localStorage.removeItem('deckcraft-gdrive-url')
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
  if (!saved) throw new Error('Link the Music for DJ folder first.')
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
  if (!saved) throw new Error('Reconnect Google Drive Music for DJ in the library.')
  const permission = saved.handle.queryPermission
    ? await saved.handle.queryPermission({ mode: 'read' })
    : 'granted'
  if (permission !== 'granted') {
    const next = await saved.handle.requestPermission({ mode: 'read' })
    if (next !== 'granted') throw new Error('Reconnect Google Drive Music for DJ in the library.')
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
  const album = parts.length >= 2 ? parts[parts.length - 2] : 'Music for DJ'
  const artist = parts.length >= 3 ? parts[parts.length - 3] : 'Unknown Artist'
  return { title, artist, album }
}

export async function listDriveMusic(onProgress?: (label: string) => void): Promise<DriveAudio[]> {
  const folderId = gdriveFolderId()
  const key = gdriveApiKey()
  if (!folderId) throw new Error('Save a Google Drive folder link or folder id first.')
  if (!/^[a-zA-Z0-9_-]+$/.test(folderId)) throw new Error('That Google Drive folder id is not valid.')
  if (!key) throw new Error('Add a Google API key to list that Drive folder from the cloud.')
  const files: DriveAudio[] = []
  await walkDrive(folderId, '', files, key, onProgress)
  return files
}

export async function downloadDriveFile(fileId: string) {
  const key = gdriveApiKey()
  if (!key) throw new Error('Add a Google API key in the library to download this Drive song.')
  if (!/^[a-zA-Z0-9_-]+$/.test(fileId)) throw new Error('That Google Drive file id is not valid.')
  const url = `${DRIVE}/files/${encodeURIComponent(fileId)}?alt=media&key=${encodeURIComponent(key)}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Google Drive could not download this song (${response.status}).`)
  return response.blob()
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
    if (out.length > 8000) throw new Error('Stopped after 8000 Google Drive songs.')
  }
}

async function walkDrive(
  folderId: string,
  prefix: string,
  out: DriveAudio[],
  key: string,
  onProgress?: (label: string) => void,
) {
  let pageToken = ''
  do {
    const query = new URLSearchParams({
      q: `'${folderId.replace(/'/g, '')}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType)',
      pageSize: '200',
      key,
    })
    if (pageToken) query.set('pageToken', pageToken)
    const response = await fetch(`${DRIVE}/files?${query.toString()}`)
    const data = await response.json() as {
      nextPageToken?: string
      files?: { id: string; name: string; mimeType: string }[]
      error?: { message?: string }
    }
    if (!response.ok) throw new Error(data.error?.message || `Google Drive listing failed (${response.status}).`)
    for (const file of data.files || []) {
      if (file.mimeType === 'application/vnd.google-apps.folder') {
        if (!/^[a-zA-Z0-9_-]+$/.test(file.id)) continue
        await walkDrive(file.id, `${prefix}${file.name}/`, out, key, onProgress)
        continue
      }
      if (!AUDIO.test(file.name) && !file.mimeType.startsWith('audio/')) continue
      const path = `${prefix}${file.name}`
      out.push({ id: file.id, name: file.name, path })
      onProgress?.(`Found ${path}`)
      if (out.length > 8000) throw new Error('Stopped after 8000 Google Drive songs.')
    }
    pageToken = data.nextPageToken || ''
  } while (pageToken)
}
