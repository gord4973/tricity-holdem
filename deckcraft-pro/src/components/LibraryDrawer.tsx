import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { bpmCompatible, formatClock, formatTrackTime, harmonicRelation, harmonicTone, parseCamelot } from '../audio/camelot'
import type { DeckId, TrackSource } from '../audio/types'
import type { TrackRecord } from '../lib/db'
import { sliceAudioBuffer } from '../audio/wav'
import { useCatalogRevision, useEngineRevision } from '../hooks'
import { catalog, engine } from '../studio'
import { libraryPlaylistTrack, addPlaylistTrack, createPlaylist, readPlaylistBank, readPlaylists, subscribePlaylists, playlistRevision } from '../lib/playlists'
import type { PlaylistTrack } from '../lib/playlists'
import { loadYoutubeCatalog, type YoutubeSong } from '../lib/youtubeCatalog'
import { crateRevision, isPlayed, subscribeCrate, toggleTag, trackKey } from '../lib/crate'
import { matchesSearch, searchTokens, trackSearchText } from '../lib/search'
import { CratePanel } from './CratePanel'
import { TouchPreview } from './TouchPreview'
import { GoogleDrivePanel } from './GoogleDrivePanel'
import { OneDrivePanel } from './OneDrivePanel'
import { PlaylistsPanel } from './PlaylistsPanel'
import { SearchField } from './SearchField'
import { YoutubeSongsPanel } from './YoutubeSongsPanel'

const SOURCE: Record<TrackSource, string> = {
  builtin: 'Built-in',
  local: 'Local iPad',
  'google-drive': 'Google Drive',
  gdrive: 'Google Drive',
  onedrive: 'OneDrive',
  'onedrive-cloud': 'OneDrive Cloud',
  url: 'Cloud URL',
}

type SortKey = 'title' | 'artist' | 'album' | 'bpm' | 'key' | 'duration' | 'source'

export function LibraryDrawer({
  open,
  selected,
  loadTarget,
  startTab,
  onClose,
  onLoad,
  onLoadYoutube,
  onLoadPlaylistTrack,
}: {
  open: boolean
  selected: DeckId
  loadTarget: DeckId | null
  startTab?: 'library' | 'onedrive' | 'gdrive' | 'youtube' | 'playlists' | 'tags' | 'history'
  onClose: () => void
  onLoad: (track: TrackRecord, deck: DeckId) => void
  onLoadYoutube: (song: YoutubeSong, deck: DeckId) => void
  onLoadPlaylistTrack: (track: PlaylistTrack, deck: DeckId) => void
}) {
  useCatalogRevision()
  useEngineRevision()
  useSyncExternalStore(subscribeCrate, crateRevision, crateRevision)
  useSyncExternalStore(subscribePlaylists, playlistRevision, playlistRevision)
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('title')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [crate, setCrate] = useState('all')
  const [bpmOnly, setBpmOnly] = useState(false)
  const [note, setNote] = useState('')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [cloudOpen, setCloudOpen] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [tab, setTab] = useState<'library' | 'onedrive' | 'gdrive' | 'youtube' | 'playlists' | 'tags' | 'history'>('onedrive')
  const [matchDeck, setMatchDeck] = useState<DeckId | null>(null)
  const [playlistTrack, setPlaylistTrack] = useState<TrackRecord | null>(null)
  const [sourceFilter, setSourceFilter] = useState<'all' | 'demos' | 'onedrive' | 'gdrive'>('all')
  const [youtubeCount, setYoutubeCount] = useState(0)

  useEffect(() => {
    if (open && loadTarget) setTab('library')
  }, [open, loadTarget])

  useEffect(() => {
    if (open && startTab && !loadTarget) setTab(startTab)
  }, [open, startTab, loadTarget])

  useEffect(() => {
    if (!open) return
    void loadYoutubeCatalog().then((songs) => setYoutubeCount(songs.length)).catch(() => setYoutubeCount(0))
  }, [open])

  const reference = engine.decks[engine.masterDeck].loaded
    ? engine.decks[engine.masterDeck]
    : engine.decks.A.loaded
      ? engine.decks.A
      : engine.decks.B

  const crateName = (id: string) => catalog.crates.find((item) => item.id === id)?.name || ({ demo: 'Demo crate', local: 'On this iPad', cloud: 'Cloud links', onedrive: 'OneDrive Music', gdrive: 'Google Drive' } as Record<string, string>)[id] || id
  const [shown, setShown] = useState(250)

  const rows = useMemo(() => {
    const tokens = searchTokens(query)
    let list = catalog.tracks.filter((track) => {
      if (crate !== 'all' && track.crateId !== crate) return false
      if (sourceFilter === 'demos' && track.source !== 'builtin') return false
      if (sourceFilter === 'onedrive' && track.source !== 'onedrive' && track.source !== 'onedrive-cloud') return false
      if (sourceFilter === 'gdrive' && track.source !== 'gdrive' && track.source !== 'google-drive') return false
      if (!matchesSearch(trackSearchText(track), tokens)) return false
      if (bpmOnly && reference.loaded && !bpmCompatible(track.bpm, reference.effectiveBpm || reference.originalBpm)) return false
      if (matchDeck) {
        const deck = engine.decks[matchDeck]
        if (deck.loaded) {
          if (!bpmCompatible(track.bpm, deck.effectiveBpm || deck.originalBpm)) return false
          const relation = harmonicRelation(track.key, deck.key)
          if (relation === 'clash' || relation === 'unknown') return false
        }
      }
      return true
    })
    list = [...list].sort((a, b) => compare(a, b, sortKey) * (sortDir === 'asc' ? 1 : -1))
    return list
  }, [query, sortKey, sortDir, crate, bpmOnly, sourceFilter, matchDeck, reference.loaded, reference.effectiveBpm, reference.originalBpm, catalog.tracks, catalog.revision])

  useEffect(() => {
    setShown(250)
  }, [query, crate, sourceFilter, matchDeck, bpmOnly])

  function header(key: SortKey, label: string) {
    return (
      <button
        type="button"
        className={sortKey === key ? 'sort on' : 'sort'}
        onClick={() => {
          if (sortKey === key) setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
          else {
            setSortKey(key)
            setSortDir(key === 'title' || key === 'artist' ? 'asc' : 'desc')
          }
        }}
      >
        {label}
        {sortKey === key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
      </button>
    )
  }

  async function importFiles(files: File[]) {
    if (!engine.ctx) {
      engine.flash('Power on the console before importing.')
      return
    }
    try {
      setNote('Reading files…')
      await catalog.importFiles(engine.ctx, files, (label) => setNote(label))
      setNote(`Imported ${files.length} file${files.length === 1 ? '' : 's'}.`)
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Import failed.')
    }
  }

  async function preview(track: TrackRecord) {
    if (!engine.ctx) return
    if (previewId === track.id) {
      engine.stopPreview()
      setPreviewId(null)
      return
    }
    try {
      const buffer = await catalog.materialize(engine.ctx, track)
      const start = Math.min(8, Math.max(0, buffer.duration * 0.2))
      const end = Math.min(buffer.duration, start + 10)
      engine.preview(sliceAudioBuffer(engine.ctx, buffer, start, end))
      setPreviewId(track.id)
    } catch (error) {
      engine.flash(error instanceof Error ? error.message : 'Preview failed. The host may be blocking the download.')
    }
  }

  if (!open) return null

  return (
    <div className="overlay" data-testid="library-panel" role="dialog" aria-label="Master song library">
      <div className="sheet">
        <header className="sheet-bar">
          <div>
            <strong>Master song library</strong>
            <p>On iPad, the Files picker includes On My iPad, iCloud Drive, Google Drive, and OneDrive.</p>
            {loadTarget ? (
              <p className={`lib-target deck-${loadTarget.toLowerCase()}`} data-testid="library-load-target">
                Load a song onto Deck {loadTarget}
              </p>
            ) : null}
          </div>
          <div className="pair">
            <button type="button" data-testid="library-playlists" onClick={() => setTab('playlists')}>Playlists</button>
            <button type="button" onClick={onClose}>Close</button>
          </div>
        </header>
        <div className="lib-tabs" role="tablist" aria-label="Library sections">
          <button type="button" role="tab" aria-selected={tab === 'library'} className={tab === 'library' ? 'on' : ''} data-testid="library-tab" onClick={() => setTab('library')}>Library</button>
          <button type="button" role="tab" aria-selected={tab === 'onedrive'} className={tab === 'onedrive' ? 'on' : ''} data-testid="onedrive-tab" data-help="onedrive" onClick={() => setTab('onedrive')}>OneDrive Music</button>
          <button type="button" role="tab" aria-selected={tab === 'gdrive'} className={tab === 'gdrive' ? 'on' : ''} data-testid="gdrive-tab" data-help="gdrive" onClick={() => setTab('gdrive')}>Google Drive</button>
          <button type="button" role="tab" aria-selected={tab === 'youtube'} className={tab === 'youtube' ? 'on' : ''} data-testid="youtube-tab" data-help="youtube-songs" onClick={() => setTab('youtube')}>YouTube Songs{youtubeCount ? ` (${youtubeCount.toLocaleString()})` : ''}</button>
          <button type="button" role="tab" aria-selected={tab === 'playlists'} className={tab === 'playlists' ? 'on' : ''} data-testid="playlists-tab" data-help="playlists" onClick={() => setTab('playlists')}>Playlists</button>
          <button type="button" role="tab" aria-selected={tab === 'tags'} className={tab === 'tags' ? 'on' : ''} data-testid="tags-tab" data-help="tag-list" onClick={() => setTab('tags')}>Up Next</button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'on' : ''} data-testid="history-tab" data-help="history" onClick={() => setTab('history')}>History</button>
        </div>
        <div className="bank-row" data-help="playlist-bank" data-testid="playlist-bank">
          {readPlaylistBank().map((id) => {
            const playlist = readPlaylists().find((item) => item.id === id)
            if (!playlist) return null
            return <button key={id} type="button" onClick={() => setTab('playlists')}>{playlist.name}</button>
          })}
        </div>
        {tab === 'onedrive' ? (
          <>
            {note ? <p className="note">{note}</p> : null}
            <OneDrivePanel
              onNote={setNote}
              onShowCrate={() => {
                setSourceFilter('onedrive')
                setTab('library')
              }}
            />
          </>
        ) : tab === 'gdrive' ? (
          <>
            {note ? <p className="note">{note}</p> : null}
            <GoogleDrivePanel
              onNote={setNote}
              onLoad={onLoad}
              onShowCrate={() => {
                setSourceFilter('gdrive')
                setTab('library')
              }}
            />
          </>
        ) : tab === 'youtube' ? (
          <>
            {note ? <p className="note">{note}</p> : null}
            <YoutubeSongsPanel loadTarget={loadTarget} onLoad={onLoadYoutube} onNote={setNote} />
          </>
        ) : tab === 'playlists' ? (
          <>
            {note ? <p className="note">{note}</p> : null}
            <PlaylistsPanel loadTarget={loadTarget} onLoadTrack={onLoadPlaylistTrack} onNote={setNote} />
          </>
        ) : tab === 'tags' || tab === 'history' ? (
          <CratePanel
            mode={tab}
            onLoadTrack={onLoad}
            onLoadYoutube={(songId, deck) => {
              void loadYoutubeCatalog().then((songs) => {
                const song = songs.find((item) => item.id === songId)
                if (song) onLoadYoutube(song, deck)
              })
            }}
          />
        ) : (
        <>
        <div className="lib-tools">
          <SearchField value={query} onChange={setQuery} placeholder="Search words in any order" ariaLabel="Search library" testId="library-search" helpId="library-search" />
          <label className="check">
            <input type="checkbox" checked={bpmOnly} onChange={(event) => setBpmOnly(event.target.checked)} />
            ±6% BPM
          </label>
          <select value={crate} aria-label="Crate" onChange={(event) => setCrate(event.target.value)}>
            <option value="all">All crates</option>
            {Array.from(new Set(['demo', 'local', 'cloud', 'onedrive', 'gdrive', ...catalog.crates.map((item) => item.id), ...catalog.tracks.map((track) => track.crateId)])).map((id) => (
              <option key={id} value={id}>{crateName(id)}</option>
            ))}
          </select>
          <FileButton label="Import files" multiple onFiles={(files) => void importFiles(files)} />
          <FolderButton onFiles={(files) => void importFiles(files)} />
          <button type="button" onClick={() => setCloudOpen(true)}>Cloud link</button>
          <button type="button" onClick={() => setListOpen(true)}>Import / export</button>
          <CrateForm />
        </div>
        <div className="source-chips" role="group" aria-label="Source filter">
          <button type="button" className={sourceFilter === 'all' ? 'on' : ''} data-testid="filter-all" onClick={() => setSourceFilter('all')}>All</button>
          <button type="button" className={sourceFilter === 'demos' ? 'on' : ''} data-testid="filter-demos" onClick={() => setSourceFilter('demos')}>Demos</button>
          <button type="button" className={sourceFilter === 'onedrive' ? 'on' : ''} data-testid="onedrive-filter" onClick={() => setSourceFilter('onedrive')}>OneDrive</button>
          <button type="button" className={sourceFilter === 'gdrive' ? 'on' : ''} data-testid="gdrive-filter" onClick={() => setSourceFilter('gdrive')}>Google Drive</button>
          <button type="button" className={matchDeck === 'A' ? 'on' : ''} data-testid="match-a" data-help="match-track" onClick={() => setMatchDeck(matchDeck === 'A' ? null : 'A')}>Match Deck A</button>
          <button type="button" className={matchDeck === 'B' ? 'on' : ''} data-testid="match-b" data-help="match-track" onClick={() => setMatchDeck(matchDeck === 'B' ? null : 'B')}>Match Deck B</button>
        </div>
        {note ? <p className="note">{note}</p> : null}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{header('title', 'Song')}</th>
                <th>{header('artist', 'Artist')}</th>
                <th>{header('album', 'Album')}</th>
                <th>{header('bpm', 'BPM')}</th>
                <th>{header('key', 'Key')}</th>
                <th>{header('duration', 'Time')}</th>
                <th>{header('source', 'Source')}</th>
                <th>Match</th>
                <th>Crate</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((track) => {
                const relation = reference.loaded ? harmonicRelation(track.key, reference.key) : 'unknown'
                const tone = harmonicTone(relation)
                const href = safeHref(track.url)
                return (
                  <tr key={track.id} data-testid={`track-${track.id}`} className={isPlayed(trackKey('track', track.id)) ? 'is-played' : ''}>
                    <td>
                      <button type="button" className="linkish" onClick={() => onLoad(track, selected)}>
                        {track.title}
                      </button>
                      <TouchPreview track={track} />
                    </td>
                    <td>{track.artist}</td>
                    <td>{track.album}</td>
                    <td className="num">{track.bpm ? (track.source === 'gdrive' || track.source === 'google-drive' ? Math.round(track.bpm) : track.bpm.toFixed(1)) : '—'}</td>
                    <td className={`num ${tone === 'good' ? 'key-good' : ''}`}>{track.key || '—'}</td>
                    <td className="num">{track.duration ? (track.source === 'gdrive' || track.source === 'google-drive' ? formatTrackTime(track.duration) : formatClock(track.duration)) : '—'}</td>
                    <td>{SOURCE[track.source] || track.source}</td>
                    <td><i className={`dot ${tone}`} title={relation} /></td>
                    <td>
                      <select
                        aria-label={`Crate for ${track.title}`}
                        value={track.crateId}
                        onChange={(event) => void catalog.moveToCrate(track.id, event.target.value)}
                      >
                        {Array.from(new Set([track.crateId, 'demo', 'local', 'cloud', 'onedrive', 'gdrive', ...catalog.crates.map((item) => item.id)])).map((id) => (
                          <option key={id} value={id}>{crateName(id)}</option>
                        ))}
                      </select>
                    </td>
                    <td className="actions">
                      <button type="button" className={loadTarget === 'A' ? 'load-deck-a is-target' : 'load-deck-a'} data-testid={`load-a-${track.id}`} onClick={() => onLoad(track, 'A')}>A</button>
                      <button type="button" className={loadTarget === 'B' ? 'load-deck-b is-target deck-b' : 'load-deck-b'} data-testid={`load-b-${track.id}`} onClick={() => onLoad(track, 'B')}>B</button>
                      <button type="button" data-testid={`playlist-add-${track.id}`} onClick={() => setPlaylistTrack(track)}>+ Playlist</button>
                      <button type="button" data-testid={`tag-${track.id}`} onClick={() => toggleTag({ key: trackKey('track', track.id), kind: 'track', refId: track.id, title: track.title, artist: track.artist, bpm: track.bpm || null })}>Up Next</button>
                      <button type="button" onClick={() => void preview(track)}>{previewId === track.id ? 'Stop' : 'Preview'}</button>
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer">Open link</a>
                      ) : (
                        <button type="button" disabled>Open link</button>
                      )}
                      {track.source !== 'builtin' ? (
                        <button type="button" onClick={() => void catalog.removeTrack(track.id)}>Remove</button>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!rows.length ? <p className="empty">No tracks match. Power on to craft the demo crate, or import audio.</p> : null}
          {rows.length > shown ? (
            <button type="button" data-testid="library-show-more" onClick={() => setShown((count) => count + 250)}>
              Show more ({rows.length - shown} left)
            </button>
          ) : null}
        </div>
        {cloudOpen ? <CloudForm onClose={() => setCloudOpen(false)} onNote={setNote} /> : null}
        {listOpen ? <ListForm onClose={() => setListOpen(false)} onNote={setNote} /> : null}
        {playlistTrack ? <LibraryPlaylistPick track={playlistTrack} onClose={() => setPlaylistTrack(null)} onNote={setNote} /> : null}
        </>
        )}
      </div>
    </div>
  )
}

function LibraryPlaylistPick({ track, onClose, onNote }: { track: TrackRecord; onClose: () => void; onNote: (note: string) => void }) {
  const [name, setName] = useState('')
  const playlists = readPlaylists()
  return (
    <form
      className="modal"
      onSubmit={(event) => {
        event.preventDefault()
        const playlist = createPlaylist(name)
        addPlaylistTrack(playlist.id, libraryPlaylistTrack(track))
        onNote(`Added ${track.title} to ${playlist.name}.`)
        onClose()
      }}
    >
      <h3>Add to playlist</h3>
      <p>{track.title} · {track.artist}</p>
      <div className="od-actions">
        {playlists.map((playlist) => (
          <button
            key={playlist.id}
            type="button"
            onClick={() => {
              addPlaylistTrack(playlist.id, libraryPlaylistTrack(track))
              onNote(`Added ${track.title} to ${playlist.name}.`)
              onClose()
            }}
          >
            {playlist.name}
          </button>
        ))}
      </div>
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New playlist name" aria-label="New playlist name" />
      <div className="pair">
        <button type="submit">Create and add</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

function compare(a: TrackRecord, b: TrackRecord, key: SortKey) {
  if (key === 'bpm' || key === 'duration') return (a[key] || 0) - (b[key] || 0)
  if (key === 'key') return keyRank(a.key) - keyRank(b.key)
  return String(a[key] || '').localeCompare(String(b[key] || ''))
}

function keyRank(key: string) {
  const parsed = parseCamelot(key)
  if (!parsed) return 999
  return parsed.number * 2 + (parsed.letter === 'B' ? 1 : 0)
}

function safeHref(url: string) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString()
  } catch {
    /* not a link */
  }
  return ''
}

function FileButton({ label, multiple, onFiles }: { label: string; multiple?: boolean; onFiles: (files: File[]) => void }) {
  return (
    <label className="file-btn">
      {label}
      <input
        className="sr-only"
        type="file"
        multiple={multiple}
        accept="audio/*,.mp3,.wav,.wave,.m4a,.aac,.flac,.ogg,.oga,.opus,.aif,.aiff,.mp4,.caf"
        onChange={(event) => {
          onFiles([...(event.target.files || [])])
          event.target.value = ''
        }}
      />
    </label>
  )
}

function FolderButton({ onFiles }: { onFiles: (files: File[]) => void }) {
  return (
    <label className="file-btn">
      Import folder
      <input
        className="sr-only"
        type="file"
        multiple
        ref={(node) => {
          node?.setAttribute('webkitdirectory', '')
          node?.setAttribute('directory', '')
        }}
        onChange={(event) => {
          onFiles([...(event.target.files || [])])
          event.target.value = ''
        }}
      />
    </label>
  )
}

function CrateForm() {
  const [name, setName] = useState('')
  return (
    <form
      className="crate-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim()) return
        void catalog.addCrate(name)
        setName('')
      }}
    >
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New crate" aria-label="New crate name" />
      <button type="submit">Add</button>
    </form>
  )
}

function CloudForm({ onClose, onNote }: { onClose: () => void; onNote: (note: string) => void }) {
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [album, setAlbum] = useState('')
  const [bpm, setBpm] = useState('')
  const [key, setKey] = useState('')
  return (
    <form
      className="modal"
      onSubmit={(event) => {
        event.preventDefault()
        void catalog
          .importUrl(url, { title, artist, album, bpm: Number(bpm) || 0, key })
          .then((result) => {
            onNote(result.note)
            onClose()
          })
          .catch((error: unknown) => onNote(error instanceof Error ? error.message : 'Could not save that link.'))
      }}
    >
      <h3>Add a cloud link</h3>
      <p>Paste a direct audio URL, a Google Drive file link, or a OneDrive share link. Drive links are rewritten to a download URL when the file id is present. Browsers often block those downloads (CORS). If playback fails, open the link or import the file through Files, where Drive and OneDrive already appear.</p>
      <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" aria-label="Audio URL" required />
      <div className="form-grid">
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Song title" aria-label="Song title" />
        <input value={artist} onChange={(event) => setArtist(event.target.value)} placeholder="Artist" aria-label="Artist" />
        <input value={album} onChange={(event) => setAlbum(event.target.value)} placeholder="Album" aria-label="Album" />
        <input value={bpm} onChange={(event) => setBpm(event.target.value)} placeholder="BPM" aria-label="BPM" inputMode="decimal" />
        <input value={key} onChange={(event) => setKey(event.target.value)} placeholder="Key, e.g. 8A" aria-label="Key" />
      </div>
      <div className="pair">
        <button type="submit">Save link</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

function ListForm({ onClose, onNote }: { onClose: () => void; onNote: (note: string) => void }) {
  const [text, setText] = useState('')
  function download(filename: string, body: string, type: string) {
    const blob = new Blob([body], { type })
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = filename
    link.click()
    URL.revokeObjectURL(href)
  }
  return (
    <form
      className="modal"
      onSubmit={(event) => {
        event.preventDefault()
        void catalog
          .importList(text)
          .then((count) => {
            onNote(`Imported ${count} catalog row${count === 1 ? '' : 's'}. Audio is fetched when you load a row.`)
            onClose()
          })
          .catch((error: unknown) => onNote(error instanceof Error ? error.message : 'Could not read that list.'))
      }}
    >
      <h3>Master song list</h3>
      <p>Export CSV or JSON to share the catalog, including cloud hyperlinks. Import a list to rebuild it on another iPad. Files themselves stay on this device until you load a link.</p>
      <div className="pair">
        <button type="button" onClick={() => download('deckcraft-library.csv', catalog.exportCsv(), 'text/csv')}>Export CSV</button>
        <button type="button" onClick={() => download('deckcraft-library.json', catalog.exportJson(), 'application/json')}>Export JSON</button>
        <label className="file-btn">
          Open file
          <input
            className="sr-only"
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              void file.text().then(setText)
              event.target.value = ''
            }}
          />
        </label>
      </div>
      <textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste CSV or JSON" aria-label="Catalog CSV or JSON" rows={6} />
      <div className="pair">
        <button type="submit">Import list</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}
