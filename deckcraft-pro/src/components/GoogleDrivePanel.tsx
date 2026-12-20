import { useEffect, useState } from 'react'
import { safeHttpUrl } from '../lib/cloud'
import {
  folderPickerSupported,
  gdriveApiKey,
  gdriveClientId,
  gdriveFolderId,
  gdriveOpenUrl,
  linkGdriveFolder,
  linkedGdriveFolderName,
  saveGdriveApiKey,
  saveGdriveClientId,
  saveGdriveFolder,
} from '../lib/gdrive'
import { catalog, engine } from '../studio'

export function GoogleDrivePanel({ onNote, onShowCrate }: { onNote: (note: string) => void; onShowCrate: () => void }) {
  const [folderName, setFolderName] = useState('')
  const [folderInput, setFolderInput] = useState(() => gdriveOpenUrl() || gdriveFolderId())
  const [apiKey, setApiKey] = useState(gdriveApiKey)
  const [clientId, setClientId] = useState(gdriveClientId)
  const [busy, setBusy] = useState(false)
  const picker = folderPickerSupported()
  const href = safeHttpUrl(gdriveOpenUrl()) || ''

  useEffect(() => {
    void linkedGdriveFolderName().then(setFolderName).catch(() => setFolderName(''))
  }, [])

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

  return (
    <div className="od-panel" data-testid="gdrive-panel">
      <section className="od-card od-primary" data-testid="gdrive-cloud">
        <h3>Google Drive — Music for DJ</h3>
        <p>Link the synced Music for DJ folder on this computer, import songs from Files on iPad, or save your own Drive folder link. Cloud listing is optional and uses a Google API key you enter here.</p>
        <label className="od-field">
          Google Drive folder link or id
          <input
            data-testid="gdrive-folder"
            value={folderInput}
            onChange={(event) => setFolderInput(event.target.value)}
            aria-label="Google Drive folder link or id"
            placeholder="https://drive.google.com/drive/folders/…"
            autoComplete="off"
          />
        </label>
        <label className="od-field">
          Google API key (optional)
          <input
            data-testid="gdrive-key"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            aria-label="Google API key"
            autoComplete="off"
          />
        </label>
        <label className="od-field">
          OAuth client ID (optional)
          <input
            data-testid="gdrive-client"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
            aria-label="Google OAuth client ID"
            autoComplete="off"
          />
        </label>
        <div className="od-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(async () => {
              const saved = saveGdriveFolder(folderInput)
              saveGdriveApiKey(apiKey)
              saveGdriveClientId(clientId)
              setFolderInput(saved.url || saved.id)
              return saved.id ? 'Saved the Music for DJ folder.' : 'Cleared the Music for DJ folder link.'
            })}
          >
            Save Drive settings
          </button>
          <button
            type="button"
            data-testid="gdrive-sync"
            disabled={busy}
            onClick={() => void run(async () => {
              saveGdriveFolder(folderInput)
              saveGdriveApiKey(apiKey)
              const result = await catalog.syncDriveMusic(engine.ctx, (label) => onNote(label))
              return `Drive sync finished. ${result.added} new, ${result.updated} updated, ${result.total} songs.`
            })}
          >
            Sync Music for DJ
          </button>
          <button type="button" onClick={onShowCrate}>Show Google Drive crate</button>
          {href ? (
            <a className="file-btn" data-testid="gdrive-open" href={href} target="_blank" rel="noopener noreferrer">
              Open Music for DJ in Google Drive
            </a>
          ) : (
            <p>Paste your Music for DJ folder link to save an Open button.</p>
          )}
        </div>
      </section>

      <section className="od-card">
        <h3>Local synced folder</h3>
        <p>On a PC or Mac with Google Drive for Desktop, pick the Music for DJ folder once. DeckCraft scans the MP3, WAV, M4A, and FLAC files already synced there.</p>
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
        {!picker ? <p>This browser cannot keep a local folder link. Use Import from Google Drive below.</p> : null}
      </section>

      <section className="od-card">
        <h3>iPad and Files</h3>
        <p>Files → Google Drive → Music for DJ</p>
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
