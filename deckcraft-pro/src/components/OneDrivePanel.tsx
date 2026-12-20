import { useEffect, useState } from 'react'
import { safeHttpUrl } from '../lib/cloud'
import {
  DEFAULT_GRAPH_FOLDER,
  beginGraphLogin,
  folderPickerSupported,
  graphClientId,
  graphFolder,
  graphRedirectUri,
  graphSignOut,
  graphSignedIn,
  linkOnedriveFolder,
  linkedFolderName,
  onedriveMusicUrl,
  saveGraphClientId,
  saveGraphFolder,
  saveOnedriveMusicUrl,
} from '../lib/onedrive'
import { catalog, engine } from '../studio'

export function OneDrivePanel({ onNote, onShowCrate }: { onNote: (note: string) => void; onShowCrate: () => void }) {
  const [folderName, setFolderName] = useState('')
  const [musicUrl, setMusicUrl] = useState(onedriveMusicUrl)
  const [clientId, setClientId] = useState(graphClientId)
  const [folderPath, setFolderPath] = useState(graphFolder)
  const [signedIn, setSignedIn] = useState(graphSignedIn)
  const [busy, setBusy] = useState(false)
  const picker = folderPickerSupported()
  const href = safeHttpUrl(musicUrl) || ''

  useEffect(() => {
    void linkedFolderName().then(setFolderName).catch(() => setFolderName(''))
  }, [])

  async function run(task: () => Promise<string>) {
    setBusy(true)
    try {
      onNote(await task())
    } catch (error) {
      onNote(error instanceof Error ? error.message : 'OneDrive could not finish that step.')
    } finally {
      setBusy(false)
      setSignedIn(graphSignedIn())
      setFolderPath(graphFolder())
    }
  }

  return (
    <div className="od-panel" data-testid="onedrive-panel">
      <section className="od-card od-primary" data-testid="onedrive-cloud">
        <h3>Direct Cloud Sync (OneDrive Cloud)</h3>
        <p>
          Folder path <strong data-testid="onedrive-path">{folderPath || DEFAULT_GRAPH_FOLDER}</strong>
        </p>
        <p>Sign in with Microsoft to list audio in this OneDrive folder and every subfolder. Playback asks OneDrive for a fresh download each time a song is loaded.</p>
        <label className="od-field">
          Microsoft app client ID
          <input
            data-testid="onedrive-client"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
            aria-label="Microsoft app client ID"
            autoComplete="off"
          />
        </label>
        <label className="od-field">
          Folder path
          <input
            data-testid="onedrive-folder"
            value={folderPath}
            onChange={(event) => setFolderPath(event.target.value)}
            aria-label="OneDrive folder path"
          />
        </label>
        <div className="od-actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(async () => {
              saveGraphClientId(clientId)
              const saved = saveGraphFolder(folderPath)
              setFolderPath(saved)
              return `Saved client ID and folder ${saved}.`
            })}
          >
            Save cloud settings
          </button>
          {signedIn ? (
            <>
              <button
                type="button"
                data-testid="onedrive-graph-sync"
                disabled={busy}
                onClick={() => void run(async () => {
                  const result = await catalog.syncGraphMusic(engine.ctx, (label) => onNote(label))
                  return `Cloud sync finished. ${result.added} new, ${result.updated} updated, ${result.total} songs.`
                })}
              >
                Sync {folderPath || DEFAULT_GRAPH_FOLDER}
              </button>
              <button type="button" disabled={busy} onClick={() => { graphSignOut(); setSignedIn(false); onNote('Signed out of OneDrive.') }}>
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              data-testid="onedrive-signin"
              disabled={busy}
              onClick={() => void run(async () => {
                saveGraphClientId(clientId)
                saveGraphFolder(folderPath)
                await beginGraphLogin()
                return 'Opening Microsoft sign-in…'
              })}
            >
              Sign in to OneDrive
            </button>
          )}
          <button type="button" onClick={onShowCrate}>Show OneDrive crate</button>
        </div>
        <details>
          <summary>3-step Microsoft app setup</summary>
          <ol className="od-steps">
            <li>Open Microsoft Entra admin center and register a single-page app.</li>
            <li>Add this redirect URI exactly: <code data-testid="onedrive-redirect">{typeof window === 'undefined' ? '' : graphRedirectUri()}</code></li>
            <li>Add the delegated permissions <code>Files.Read</code> and <code>User.Read</code>, then paste the Application (client) ID above. No client secret is used.</li>
          </ol>
        </details>
      </section>

      <section className="od-card">
        <h3>Local synced folder</h3>
        <p>Requires Windows OneDrive desktop sync on this PC. This links the folder already synced by the OneDrive app. It does not sign in to OneDrive cloud.</p>
        {folderName ? <p data-testid="onedrive-linked">Linked folder: {folderName}</p> : null}
        <div className="od-actions">
          {folderName ? (
            <button
              type="button"
              data-testid="onedrive-rescan"
              disabled={busy || !picker}
              onClick={() => void run(async () => {
                const result = await catalog.syncLinkedFolder(engine.ctx, (label) => onNote(label))
                return `Rescanned ${folderName}. ${result.added} new, ${result.updated} updated, ${result.total} songs.`
              })}
            >
              Reconnect & Rescan OneDrive
            </button>
          ) : (
            <button
              type="button"
              data-testid="onedrive-link"
              disabled={busy || !picker}
              onClick={() => void run(async () => {
                const name = await linkOnedriveFolder()
                setFolderName(name)
                const result = await catalog.syncLinkedFolder(engine.ctx, (label) => onNote(label))
                return `Linked ${name}. ${result.added} new, ${result.total} songs in the library.`
              })}
            >
              Link Local Synced OneDrive Folder (PC)
            </button>
          )}
          {folderName ? (
            <button
              type="button"
              disabled={busy || !picker}
              onClick={() => void run(async () => {
                const name = await linkOnedriveFolder()
                setFolderName(name)
                const result = await catalog.syncLinkedFolder(engine.ctx, (label) => onNote(label))
                return `Linked ${name}. ${result.added} new, ${result.total} songs in the library.`
              })}
            >
              Choose a different folder
            </button>
          ) : null}
        </div>
        {!picker ? <p>This browser cannot keep a local folder link. Use Direct Cloud Sync, or Import from OneDrive below.</p> : null}
      </section>

      <section className="od-card">
        <h3>iPad and Files</h3>
        <p>Browse → OneDrive → Music</p>
        <div className="od-actions">
          <label className="file-btn" data-testid="onedrive-ipad-import">
            Import from OneDrive (iPad / Files)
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
                  const added = await catalog.importOnedriveFiles(engine.ctx, files, (label) => onNote(label))
                  return added ? `Added ${added} OneDrive song${added === 1 ? '' : 's'}.` : 'Those songs are already in the library.'
                })
              }}
            />
          </label>
          {href ? (
            <a className="file-btn" data-testid="onedrive-open" href={href} target="_blank" rel="noopener noreferrer">
              Open My OneDrive Music
            </a>
          ) : (
            <p>Paste your OneDrive Music web link below to save an Open button.</p>
          )}
        </div>
        <label className="od-field">
          OneDrive Music link
          <input
            data-testid="onedrive-url"
            value={musicUrl}
            onChange={(event) => setMusicUrl(event.target.value)}
            aria-label="OneDrive Music link"
            placeholder="https://"
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(async () => {
            const saved = saveOnedriveMusicUrl(musicUrl)
            setMusicUrl(saved)
            return 'Saved the OneDrive Music link.'
          })}
        >
          Save link
        </button>
      </section>
    </div>
  )
}
