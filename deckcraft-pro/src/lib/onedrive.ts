import { safeHttpUrl } from './cloud'
import { dbGetHandle, dbPutHandle } from './db'

export const DEFAULT_GRAPH_FOLDER = 'Music'
const GRAPH_SCOPES = 'Files.Read User.Read offline_access'
const HANDLE_ID = 'onedrive-music'
const AUDIO = /\.(mp3|wav|m4a|flac|ogg|aac)$/i
const GRAPH = 'https://graph.microsoft.com/v1.0'

export type LinkedFile = { path: string; name: string; file: File }

type GraphSession = { access: string; refresh: string; exp: number }

export function onedriveMusicUrl() {
  return safeHttpUrl(localStorage.getItem('deckcraft-onedrive-url') || '') || ''
}

export function saveOnedriveMusicUrl(input: string) {
  const safe = safeHttpUrl(input)
  if (!safe) throw new Error('Use an http or https OneDrive link.')
  localStorage.setItem('deckcraft-onedrive-url', safe)
  return safe
}

export function graphClientId() {
  return (localStorage.getItem('deckcraft-graph-client') || '').trim()
}

export function saveGraphClientId(id: string) {
  localStorage.setItem('deckcraft-graph-client', id.trim())
}

export function graphFolder() {
  return (localStorage.getItem('deckcraft-graph-folder') || DEFAULT_GRAPH_FOLDER).trim() || DEFAULT_GRAPH_FOLDER
}

export function saveGraphFolder(path: string) {
  const clean = path.replace(/^\/+|\/+$/g, '').replace(/\\/g, '/')
  if (!clean || clean.includes('..')) throw new Error('Use a folder path such as Music.')
  localStorage.setItem('deckcraft-graph-folder', clean)
  return clean
}

export function graphRedirectUri() {
  return window.location.origin.replace(/\/+$/, '')
}

export function graphSignedIn() {
  return !!readSession()?.access
}

export function graphSignOut() {
  localStorage.removeItem('deckcraft-graph-session')
}

export function folderPickerSupported() {
  return typeof window.showDirectoryPicker === 'function'
}

export async function linkedFolderName() {
  const saved = await dbGetHandle(HANDLE_ID)
  return saved?.name || ''
}

export async function linkOnedriveFolder() {
  if (!window.showDirectoryPicker) throw new Error('Folder linking needs Chrome or Edge on a Windows PC.')
  const handle = await window.showDirectoryPicker({ id: 'onedrive-music', mode: 'read' })
  await dbPutHandle({ id: HANDLE_ID, handle, name: handle.name })
  return handle.name
}

export async function reconnectOnedriveFolder() {
  const saved = await dbGetHandle(HANDLE_ID)
  if (!saved) throw new Error('Link the OneDrive Music folder first.')
  const permission = await saved.handle.requestPermission({ mode: 'read' })
  if (permission !== 'granted') throw new Error('OneDrive folder access was not granted.')
  return saved
}

export async function scanLinkedFolder(onProgress?: (label: string) => void): Promise<LinkedFile[]> {
  const saved = await reconnectOnedriveFolder()
  const files: LinkedFile[] = []
  await walk(saved.handle, '', files, onProgress)
  return files
}

export async function fileFromLinkedFolder(relPath: string): Promise<File> {
  const saved = await dbGetHandle(HANDLE_ID)
  if (!saved) throw new Error('Reconnect OneDrive Music in the library.')
  const permission = saved.handle.queryPermission
    ? await saved.handle.queryPermission({ mode: 'read' })
    : 'granted'
  if (permission !== 'granted') {
    const next = await saved.handle.requestPermission({ mode: 'read' })
    if (next !== 'granted') throw new Error('Reconnect OneDrive Music in the library.')
  }
  const parts = relPath.split('/').filter(Boolean)
  if (!parts.length || parts.some((part) => part === '..')) throw new Error('That OneDrive path is not valid.')
  let dir = saved.handle
  for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1])
  return fileHandle.getFile()
}

export function pathFallback(relPath: string) {
  const parts = relPath.split('/').filter(Boolean)
  const file = parts[parts.length - 1] || relPath
  const title = file.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled'
  const album = parts.length >= 2 ? parts[parts.length - 2] : 'OneDrive Music'
  const artist = parts.length >= 3 ? parts[parts.length - 3] : 'Unknown Artist'
  return { title, artist, album }
}

export function stableId(prefix: string, value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619)
  return `${prefix}-${(hash >>> 0).toString(16)}`
}

export async function beginGraphLogin() {
  const clientId = graphClientId()
  if (!clientId) throw new Error('Add the Microsoft app client ID first.')
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)))
  sessionStorage.setItem('deckcraft-graph-verifier', verifier)
  sessionStorage.setItem('deckcraft-graph-state', state)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: graphRedirectUri(),
    response_mode: 'query',
    scope: GRAPH_SCOPES,
    state,
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  })
  window.location.assign(`https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params}`)
}

export async function completeGraphRedirect(): Promise<string | null> {
  const params = new URLSearchParams(window.location.search)
  const error = params.get('error_description') || params.get('error')
  const code = params.get('code')
  if (!error && !code) return null
  window.history.replaceState({}, '', graphRedirectUri() + window.location.pathname)
  if (error) throw new Error(error)
  const state = params.get('state')
  if (!state || state !== sessionStorage.getItem('deckcraft-graph-state')) throw new Error('OneDrive sign-in state did not match. Try again.')
  const verifier = sessionStorage.getItem('deckcraft-graph-verifier')
  const clientId = graphClientId()
  if (!code || !verifier || !clientId) throw new Error('OneDrive sign-in could not finish. Start again from the library.')
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: graphRedirectUri(),
    code_verifier: verifier,
    scope: GRAPH_SCOPES,
  })
  const session = await tokenRequest(body)
  writeSession(session)
  sessionStorage.removeItem('deckcraft-graph-verifier')
  sessionStorage.removeItem('deckcraft-graph-state')
  return 'OneDrive cloud sign-in complete.'
}

export type GraphAudio = {
  id: string
  name: string
  path: string
  webUrl: string
}

export async function listGraphMusic(onProgress?: (label: string) => void): Promise<GraphAudio[]> {
  const token = await graphToken()
  const candidates = graphFolderCandidates(graphFolder())
  let lastError: unknown
  for (let i = 0; i < candidates.length; i++) {
    const root = candidates[i]
    try {
      await graphGet(folderChildrenUrl(root, 1), token)
      const files = await listGraphFolder(root, token, onProgress)
      if (root !== graphFolder()) saveGraphFolder(root)
      return files
    } catch (error) {
      lastError = error
      const missing = error instanceof GraphError && error.status === 404
      if (!missing || i === candidates.length - 1) throw error
      onProgress?.(`Folder ${root} was not found. Trying ${candidates[i + 1]}.`)
    }
  }
  throw lastError instanceof Error ? lastError : new Error('OneDrive folder lookup failed.')
}

function folderChildrenUrl(root: string, top: number) {
  const encoded = root.split('/').filter(Boolean).map(encodeURIComponent).join('/')
  return `${GRAPH}/me/drive/root:/${encoded}:/children?$top=${top}&$select=id,name,file,folder,webUrl`
}

function graphFolderCandidates(path: string) {
  const clean = path.replace(/^\/+|\/+$/g, '') || DEFAULT_GRAPH_FOLDER
  const stripped = clean.replace(/^Documents\//i, '')
  return stripped && stripped !== clean ? [clean, stripped] : [clean]
}

async function listGraphFolder(root: string, token: string, onProgress?: (label: string) => void): Promise<GraphAudio[]> {
  const queue = [folderChildrenUrl(root, 200)]
  const files: GraphAudio[] = []
  const paths = new Map<string, string>([[queue[0], root]])
  while (queue.length) {
    const url = queue.shift()!
    const folderPath = paths.get(url) || root
    onProgress?.(`Reading ${folderPath}`)
    let next: string | null = url
    while (next) {
      const page = await graphGet(next, token)
      for (const item of page.value || []) {
        if (item.folder && item.id) {
          const child = `${GRAPH}/me/drive/items/${encodeURIComponent(item.id)}/children?$top=200&$select=id,name,file,folder,webUrl`
          paths.set(child, `${folderPath}/${item.name}`)
          queue.push(child)
        } else if (item.file && item.id && AUDIO.test(item.name || '')) {
          files.push({
            id: item.id,
            name: item.name,
            path: `${folderPath}/${item.name}`,
            webUrl: safeHttpUrl(item.webUrl || '') || '',
          })
        }
      }
      next = safeGraphNext(page['@odata.nextLink'])
    }
    if (files.length > 8000) throw new Error('Stopped after 8000 OneDrive songs.')
  }
  return files
}

export async function freshDownloadUrl(graphId: string) {
  const token = await graphToken()
  const item = await graphGet(`${GRAPH}/me/drive/items/${encodeURIComponent(graphId)}?$select=id,@microsoft.graph.downloadUrl`, token)
  const url = safeHttpUrl(item['@microsoft.graph.downloadUrl'] || '')
  if (!url) throw new Error('OneDrive did not return a download link for this song.')
  return url
}

async function walk(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  out: LinkedFile[],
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
    if (out.length > 8000) throw new Error('Stopped after 8000 OneDrive songs.')
  }
}

async function graphToken() {
  const session = readSession()
  if (!session) throw new Error('Sign in to OneDrive first.')
  if (session.exp > Date.now() + 60_000) return session.access
  if (!session.refresh) throw new Error('OneDrive sign-in expired. Sign in again.')
  const clientId = graphClientId()
  if (!clientId) throw new Error('Add the Microsoft app client ID first.')
  const next = await tokenRequest(new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: session.refresh,
    scope: GRAPH_SCOPES,
  }))
  writeSession({ ...next, refresh: next.refresh || session.refresh })
  return next.access
}

async function tokenRequest(body: URLSearchParams): Promise<GraphSession> {
  const response = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const data = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string }
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || 'Microsoft sign-in failed. Check the client ID and redirect URI.')
  }
  return {
    access: data.access_token,
    refresh: data.refresh_token || '',
    exp: Date.now() + Math.max(60, data.expires_in || 3600) * 1000,
  }
}

async function graphGet(url: string, token: string) {
  const safe = safeGraphNext(url) || (url.startsWith(`${GRAPH}/`) ? url : null)
  if (!safe) throw new Error('Blocked an unexpected OneDrive address.')
  const response = await fetch(safe, { headers: { Authorization: `Bearer ${token}` } })
  const data = await response.json() as {
    value?: { id: string; name: string; file?: unknown; folder?: unknown; webUrl?: string }[]
    '@odata.nextLink'?: string
    '@microsoft.graph.downloadUrl'?: string
    error?: { message?: string }
  }
  if (!response.ok) throw new GraphError(data.error?.message || `OneDrive request failed (${response.status}).`, response.status)
  return data
}

class GraphError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function safeGraphNext(url?: string) {
  if (!url) return null
  const safe = safeHttpUrl(url)
  if (!safe) return null
  const parsed = new URL(safe)
  if (parsed.hostname !== 'graph.microsoft.com') return null
  return parsed.toString()
}

function readSession(): GraphSession | null {
  try {
    const raw = localStorage.getItem('deckcraft-graph-session')
    if (!raw) return null
    const parsed = JSON.parse(raw) as GraphSession
    if (!parsed.access) return null
    return parsed
  } catch {
    return null
  }
}

function writeSession(session: GraphSession) {
  localStorage.setItem('deckcraft-graph-session', JSON.stringify(session))
}

function base64url(bytes: Uint8Array) {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
