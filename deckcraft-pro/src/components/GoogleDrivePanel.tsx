import { useEffect, useMemo, useRef, useState } from 'react'
import type { DeckId } from '../audio/types'
import type { TrackRecord } from '../lib/db'
import { safeHttpUrl } from '../lib/cloud'
import {
  DRIVE_PRESETS,
  clearGdriveCredentials,
  flushGdriveSettings,
  folderPickerSupported,
  gdriveApiKey,
  gdriveAuthMode,
  gdriveClientId,
  gdriveCredentialsSaved,
  gdriveFolderId,
  gdriveFolderLabel,
  gdriveKeyFromHost,
  gdriveOpenUrl,
  linkGdriveFolder,
  linkedGdriveFolderName,
  loadHostDriveConfig,
  readDriveIndex,
  restoreGdriveSettings,
  subscribeGdriveSettings,
  saveGdriveApiKey,
  saveGdriveAuthMode,
  saveGdriveClientId,
  saveGdriveFolder,
  type DriveAuthMode,
  type DriveScanProgress,
} from '../lib/gdrive'
import { formatTrackTime } from '../audio/camelot'
import { useCatalogRevision } from '../hooks'
import { matchesSearch, searchTokens, trackSearchText } from '../lib/search'
import { SearchField } from './SearchField'
import { catalog, engine } from '../studio'

const ORIGINS = ['https://deckcraft-pro.apps.grok.bot', 'https://tricity-club.onrender.com']

export function GoogleDrivePanel({
  onNote,
  onShowCrate,
  onLoad,
}: {
  onNote: (note: string) => void
  onShowCrate: () => void
  onLoad: (track: TrackRecord, deck: DeckId) => void
}) {
  const [folderName, setFolderName] = useState('')
  const [folderInput, setFolderInput] = useState(() => gdriveOpenUrl() || gdriveFolderId())
  const [apiKey, setApiKey] = useState(gdriveApiKey)
  const [clientId, setClientId] = useState(gdriveClientId)
  const [mode, setMode] = useState<DriveAuthMode>(gdriveAuthMode)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState<DriveScanProgress | null>(null)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(200)
  const [cachedAt, setCachedAt] = useState(0)
  const [setupOpen, setSetupOpen] = useState(() => !gdriveCredentialsSaved())
  const [showKey, setShowKey] = useState(false)
  const [savedOnDevice, setSavedOnDevice] = useState(() => gdriveCredentialsSaved())
  const [hostLoaded, setHostLoaded] = useState(() => gdriveKeyFromHost())
  const revision = useCatalogRevision()
  const abortRef = useRef<AbortController | null>(null)
  const picker = folderPickerSupported()
  const href = safeHttpUrl(gdriveOpenUrl()) || ''
  const folderId = gdriveFolderId()

  useEffect(() => {
    void linkedGdriveFolderName().then(setFolderName).catch(() => setFolderName(''))
  }, [])

  useEffect(() => {
    let cancel = false
    const syncFromStore = () => {
      if (cancel) return
      setApiKey(gdriveApiKey())
      setClientId(gdriveClientId())
      setFolderInput(gdriveOpenUrl() || gdriveFolderId())
      setMode(gdriveAuthMode())
      setSavedOnDevice(gdriveCredentialsSaved())
      setHostLoaded(gdriveKeyFromHost())
      setSetupOpen(!gdriveCredentialsSaved())
    }
    const unsubscribe = subscribeGdriveSettings(syncFromStore)
    void restoreGdriveSettings()
      .then(() => loadHostDriveConfig())
      .then(() => catalog.bootstrapHostDrive())
      .then(syncFromStore)
    return () => {
      cancel = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    let cancel = false
    void (async () => {
      const cached = await readDriveIndex(folderId)
      if (cancel) return
      if (cached?.tracks.length) {
        setCachedAt(cached.scannedAt)
        await catalog.loadCachedDriveMusic()
        if (!cancel) onNote(`Loaded ${cached.tracks.length} songs from the saved ${gdriveFolderLabel(folderId)} index.`)
      } else {
        setCachedAt(0)
      }
    })().catch(() => {
      if (!cancel) setCachedAt(0)
    })
    return () => {
      cancel = true
    }
  }, [folderId, onNote])

  const driveTracks = useMemo(() => {
    const tokens = searchTokens(query)
    return catalog.tracks.filter((track) => {
      if (track.source !== 'gdrive' && track.source !== 'google-drive') return false
      if (!track.graphId) return false
      return matchesSearch(trackSearchText(track), tokens)
    })
  }, [query, revision])

  async function run(task: () => Promise<string>) {
    setBusy(true)
    try {
      onNote(await task())
    } catch (error) {
      onNote(error instanceof Error ? error.message : 'Google Drive could not finish that step.')
    } finally {
      setBusy(false)
    }
  }

  function rememberSaved() {
    setSavedOnDevice(gdriveCredentialsSaved())
    setHostLoaded(gdriveKeyFromHost())
    setSetupOpen(!gdriveCredentialsSaved())
  }

  function saveSettings() {
    const saved = folderInput.trim() ? saveGdriveFolder(folderInput) : { id: gdriveFolderId(), url: gdriveOpenUrl() }
    saveGdriveApiKey(apiKey)
    saveGdriveClientId(clientId)
    saveGdriveAuthMode(mode)
    setApiKey(gdriveApiKey())
    setClientId(gdriveClientId())
    setFolderInput(saved.url || saved.id)
    rememberSaved()
    return saved
  }

  async function scanFolder(refresh: boolean) {
    saveSettings()
    await flushGdriveSettings()
    const controller = new AbortController()
    abortRef.current = controller
    setScanning(true)
    setBusy(true)
    setProgress({ foldersScanned: 0, tracksFound: 0, label: refresh ? 'Refreshing folder…' : 'Scanning folder…' })
    try {
      const result = await catalog.syncDriveMusic((next) => {
        setProgress((prev) => ({
          foldersScanned: Math.max(prev?.foldersScanned || 0, next.foldersScanned),
          tracksFound: next.tracksFound,
          label: next.label,
        }))
        onNote(`${next.label} · ${next.foldersScanned} folders · ${next.tracksFound} tracks`)
      }, { refresh: true, signal: controller.signal })
      setCachedAt(result.scannedAt)
      setShown(200)
      onNote(
        result.cached
          ? `Opened the saved index: ${result.total} songs. Use Refresh Folder to pick up new uploads.`
          : `Folder scan finished. ${result.added} new, ${result.updated} updated, ${result.total} songs. Audio stays in Google Drive.`,
      )
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') onNote('Google Drive scan cancelled.')
      else onNote(error instanceof Error ? error.message : 'Google Drive could not scan that folder.')
    } finally {
      abortRef.current = null
      setScanning(false)
      setBusy(false)
    }
  }

  async function analyzeMissing() {
    if (!engine.ctx) {
      onNote('Power on the console before analyzing Google Drive songs.')
      return
    }
    saveSettings()
    await flushGdriveSettings()
    const controller = new AbortController()
    abortRef.current = controller
    setScanning(true)
    setBusy(true)
    setProgress({ foldersScanned: 0, tracksFound: 0, label: 'Analyzed 0 / 0' })
    try {
      const result = await catalog.analyzeDriveTracks(engine.ctx, (done, total) => {
        setProgress({ foldersScanned: 0, tracksFound: done, label: `Analyzed ${done} / ${total}` })
        onNote(`Analyzed ${done} / ${total}`)
      }, controller.signal)
      onNote(result.total ? `Analyzed ${result.analyzed} / ${result.total} Google Drive songs.` : 'Every Google Drive song already has Time and BPM.')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') onNote('Google Drive analysis cancelled.')
      else onNote(error instanceof Error ? error.message : 'Google Drive could not analyze those songs.')
    } finally {
      abortRef.current = null
      setScanning(false)
      setBusy(false)
    }
  }

  function choosePreset(id: string, url: string) {
    setFolderInput(url)
    saveGdriveFolder(url)
    onNote(`Switched to ${DRIVE_PRESETS.find((preset) => preset.id === id)?.name || 'that folder'}.`)
  }

  return (
    <div className="od-panel" data-testid="gdrive-panel">
      <section className="od-card od-primary" data-testid="gdrive-cloud">
        <h3>Google Drive — Jukebox Music</h3>
        <p>Stream MP3, M4A, AAC, WAV, FLAC, and OGG straight from Google Drive onto Deck A or Deck B. DeckCraft keeps the song list on this device and leaves the audio in the cloud.</p>
        <div className="od-actions gd-presets" role="group" aria-label="Drive folder presets">
          {DRIVE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={folderId === preset.id ? 'on' : ''}
              data-testid={`gdrive-preset-${preset.id}`}
              onClick={() => choosePreset(preset.id, preset.url)}
            >
              {preset.name}
            </button>
          ))}
        </div>
        <label className="od-field">
          Google Drive folder link or id
            <input
              data-testid="gdrive-folder"
              value={folderInput}
              onChange={(event) => {
                const next = event.target.value
                setFolderInput(next)
                if (!next.trim()) return
                try {
                  saveGdriveFolder(next)
                } catch {
                  /* keep typing until the folder link is complete */
                }
              }}
              onBlur={() => {
                if (!folderInput.trim()) {
                  setFolderInput(gdriveOpenUrl() || gdriveFolderId())
                  return
                }
                try {
                  const saved = saveGdriveFolder(folderInput)
                  setFolderInput(saved.url || saved.id)
                } catch {
                  setFolderInput(gdriveOpenUrl() || gdriveFolderId())
                }
              }}
              aria-label="Google Drive folder link or id"
              placeholder="https://drive.google.com/drive/folders/…"
              autoComplete="off"
            />
        </label>
        <div className="od-actions" role="radiogroup" aria-label="Google Drive access">
          <label>
            <input
              type="radio"
              name="gdrive-mode"
              data-testid="gdrive-mode-key"
              checked={mode === 'key'}
              onChange={() => {
                setMode('key')
                saveGdriveAuthMode('key')
              }}
            />
            API key, link-shared folder
          </label>
          <label>
            <input
              type="radio"
              name="gdrive-mode"
              data-testid="gdrive-mode-oauth"
              checked={mode === 'oauth'}
              onChange={() => {
                setMode('oauth')
                saveGdriveAuthMode('oauth')
              }}
            />
            Google sign-in, private folder
          </label>
        </div>
        <label className="od-field">
          <span className="gd-cred-label">
            Google API key
            {savedOnDevice && gdriveApiKey() ? <span className="gd-saved" data-testid="gdrive-saved">Saved on this device</span> : null}
          </span>
          {hostLoaded ? <span className="gd-host" data-testid="gdrive-host-key">Auto-loaded from the TriCity Club server</span> : null}
          <span className="gd-key-row">
            <input
              data-testid="gdrive-key"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(event) => {
                const next = event.target.value
                setApiKey(next)
                if (next.trim()) {
                  saveGdriveApiKey(next)
                  rememberSaved()
                }
              }}
              onBlur={() => {
                if (apiKey.trim()) {
                  saveGdriveApiKey(apiKey)
                  setApiKey(gdriveApiKey())
                } else if (gdriveApiKey()) {
                  setApiKey(gdriveApiKey())
                }
                rememberSaved()
              }}
              aria-label="Google API key"
              autoComplete="off"
            />
            <button type="button" data-testid="gdrive-key-toggle" onClick={() => setShowKey((value) => !value)}>
              {showKey ? 'Hide' : 'Show'}
            </button>
          </span>
        </label>
        <label className="od-field">
          <span className="gd-cred-label">
            OAuth client ID
            {savedOnDevice && gdriveClientId() && !gdriveApiKey() ? <span className="gd-saved" data-testid="gdrive-saved">Saved on this device</span> : null}
          </span>
          <input
            data-testid="gdrive-client"
            value={clientId}
            onChange={(event) => {
              const next = event.target.value
              setClientId(next)
              if (next.trim()) {
                saveGdriveClientId(next)
                rememberSaved()
              }
            }}
            onBlur={() => {
              if (clientId.trim()) {
                saveGdriveClientId(clientId)
                setClientId(gdriveClientId())
              } else if (gdriveClientId()) {
                setClientId(gdriveClientId())
              }
              rememberSaved()
            }}
            aria-label="Google OAuth client ID"
            autoComplete="off"
          />
        </label>
        <p data-testid="gdrive-saved-note">Saved keys stay on this device and this website address. A PC and an iPad keep separate copies, and deckcraft-pro.apps.grok.bot does not share them with tricity-club.onrender.com.</p>
        <div className="od-actions">
          <button
            type="button"
            data-testid="gdrive-save"
            disabled={busy}
            onClick={() => void run(async () => {
              const saved = saveSettings()
              await flushGdriveSettings()
              return saved.id ? `Saved ${gdriveFolderLabel(saved.id)} on this device.` : 'Google Drive settings saved on this device.'
            })}
          >
            Save Drive settings
          </button>
          <button
            type="button"
            data-testid="gdrive-clear"
            disabled={busy || !savedOnDevice}
            onClick={() => void run(async () => {
              clearGdriveCredentials()
              await flushGdriveSettings()
              setApiKey('')
              setClientId('')
              setSavedOnDevice(false)
              setHostLoaded(false)
              setSetupOpen(true)
              return 'Cleared the saved Google Drive API key and client ID on this device.'
            })}
          >
            Clear saved credentials
          </button>
          <button
            type="button"
            data-testid="gdrive-sync"
            disabled={busy}
            onClick={() => void scanFolder(false)}
          >
            Scan Folder
          </button>
          <button
            type="button"
            data-testid="gdrive-refresh"
            disabled={busy}
            onClick={() => void scanFolder(true)}
          >
            Refresh Folder
          </button>
          <button
            type="button"
            data-testid="gdrive-analyze"
            disabled={busy}
            onClick={() => void analyzeMissing()}
          >
            Analyze Time & BPM
          </button>
          {scanning ? (
            <button
              type="button"
              data-testid="gdrive-cancel"
              onClick={() => abortRef.current?.abort()}
            >
              Cancel
            </button>
          ) : null}
          <button type="button" onClick={onShowCrate}>Show Google Drive crate</button>
          {href ? (
            <a className="file-btn" data-testid="gdrive-open" href={href} target="_blank" rel="noopener noreferrer">
              Open {gdriveFolderLabel()} in Google Drive
            </a>
          ) : null}
        </div>
        {progress ? (
          <p data-testid="gdrive-progress">
            Folders scanned: {progress.foldersScanned} · Tracks found: {progress.tracksFound}
            {progress.label ? ` · ${progress.label}` : ''}
          </p>
        ) : cachedAt ? (
          <p data-testid="gdrive-progress">Saved index ready · {driveTracks.length} tracks</p>
        ) : (
          <p data-testid="gdrive-progress">No saved index for this folder yet. Scan Folder to list the songs.</p>
        )}
      </section>

      <details className="od-card" data-testid="gdrive-setup" open={setupOpen} onToggle={(event) => setSetupOpen(event.currentTarget.open)}>
        <summary>1-minute Google Drive setup</summary>
        <p>Pick one path. The API key is the fastest on an iPad, PC, or club laptop when the folder is shared by link. Google sign-in keeps the folder private.</p>
        <strong>API key, no sign-in</strong>
        <ol className="od-steps">
          <li>Open Google Cloud Console and create or choose a project.</li>
          <li>Enable the Google Drive API.</li>
          <li>Create an API key. Restrict it to the Google Drive API, and allow these websites: {ORIGINS.join(' and ')}.</li>
          <li>In Google Drive, share the folder so anyone with the link can view it.</li>
          <li>Paste the API key above and choose API key. DeckCraft saves it on this device as soon as you paste it.</li>
        </ol>
        <strong>OAuth client ID, private folder</strong>
        <ol className="od-steps">
          <li>In the same Google Cloud project, set up the OAuth consent screen.</li>
          <li>Create an OAuth 2.0 Client ID for a Web application.</li>
          <li>Add both Authorized JavaScript origins: {ORIGINS[0]} and {ORIGINS[1]}.</li>
          <li>Paste the client ID above and choose Google sign-in. DeckCraft saves it on this device as soon as you paste it.</li>
          <li>Tap Scan Folder and sign in with the Google account that owns the folder. DeckCraft asks only for read access.</li>
        </ol>
      </details>

      <section className="od-card" data-testid="gdrive-tracks">
        <h3>Drive songs</h3>
        <label className="od-field">
          Search words in any order: title, artist, or folder
          <SearchField
            testId="gdrive-search"
            value={query}
            onChange={(value) => {
              setQuery(value)
              setShown(200)
            }}
            ariaLabel="Search Google Drive songs"
            placeholder="Words in any order"
          />
        </label>
        <div className="gd-list">
          {driveTracks.slice(0, shown).map((track) => (
            <div key={track.id} className="gd-row" data-testid={`gdrive-track-${track.id}`}>
              <div>
                <strong>{track.title}</strong>
                <p>{track.artist}{track.relPath ? ` · ${track.relPath}` : ''}</p>
                <p>
                  <span data-testid={`gdrive-time-${track.id}`}>{track.duration ? formatTrackTime(track.duration) : '—'}</span>
                  {' · '}
                  <span data-testid={`gdrive-bpm-${track.id}`}>{track.bpm ? Math.round(track.bpm) : '—'} BPM</span>
                </p>
              </div>
              <div className="od-actions">
                <button type="button" className="load-deck-a" data-testid={`gdrive-load-a-${track.id}`} onClick={() => onLoad(track, 'A')}>Load A</button>
                <button type="button" className="load-deck-b" data-testid={`gdrive-load-b-${track.id}`} onClick={() => onLoad(track, 'B')}>Load B</button>
              </div>
            </div>
          ))}
        </div>
        {!driveTracks.length ? <p>No cloud songs match. Scan the folder after the API key or Google sign-in is saved.</p> : null}
        {driveTracks.length > shown ? (
          <button type="button" onClick={() => setShown((count) => count + 200)}>
            Show more ({driveTracks.length - shown} left)
          </button>
        ) : null}
      </section>

      <section className="od-card">
        <h3>Local synced folder</h3>
        <p>Optional. On a PC or Mac with Google Drive for Desktop, you can still link a synced folder. That path reads files already on the computer. Cloud streaming above does not copy the library onto this device.</p>
        {folderName ? <p data-testid="gdrive-linked">Linked folder: {folderName}</p> : null}
        <div className="od-actions">
          {folderName ? (
            <button
              type="button"
              data-testid="gdrive-rescan"
              disabled={busy || !picker}
              onClick={() => void run(async () => {
                const result = await catalog.syncGdriveFolder(engine.ctx, (label) => onNote(label))
                return `Rescanned ${folderName}. ${result.added} new, ${result.updated} updated, ${result.total} songs.`
              })}
            >
              Reconnect & Rescan Google Drive
            </button>
          ) : (
            <button
              type="button"
              data-testid="gdrive-link"
              disabled={busy || !picker}
              onClick={() => void run(async () => {
                const name = await linkGdriveFolder()
                setFolderName(name)
                const result = await catalog.syncGdriveFolder(engine.ctx, (label) => onNote(label))
                return `Linked ${name}. ${result.added} new, ${result.total} songs in the library.`
              })}
            >
              Link Local Synced Google Drive Folder (PC)
            </button>
          )}
          {folderName ? (
            <button
              type="button"
              disabled={busy || !picker}
              onClick={() => void run(async () => {
                const name = await linkGdriveFolder()
                setFolderName(name)
                const result = await catalog.syncGdriveFolder(engine.ctx, (label) => onNote(label))
                return `Linked ${name}. ${result.added} new, ${result.total} songs in the library.`
              })}
            >
              Choose a different folder
            </button>
          ) : null}
        </div>
        {!picker ? <p>This browser cannot keep a local folder link. Use cloud streaming above.</p> : null}
      </section>

      <section className="od-card">
        <h3>iPad and Files</h3>
        <p>Optional import from Files. This copies the chosen songs onto this device. For the full Jukebox Music library, use cloud streaming.</p>
        <div className="od-actions">
          <label className="file-btn" data-testid="gdrive-ipad-import">
            Import from Google Drive (iPad / Files)
            <input
              className="sr-only"
              type="file"
              multiple
              accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac"
              onChange={(event) => {
                const files = [...(event.target.files || [])]
                event.target.value = ''
                if (!files.length) return
                void run(async () => {
                  const added = await catalog.importGdriveFiles(engine.ctx, files, (label) => onNote(label))
                  return added ? `Added ${added} Google Drive song${added === 1 ? '' : 's'}.` : 'Those songs are already in the library.'
                })
              }}
            />
          </label>
        </div>
      </section>
    </div>
  )
}
