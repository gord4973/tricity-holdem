import { useMemo, useState, useSyncExternalStore } from 'react'
import type { DeckId } from '../audio/types'
import {
  createPlaylist,
  deletePlaylist,
  duplicatePlaylist,
  exportPlaylists,
  importPlaylists,
  movePlaylistTrack,
  playlistRevision,
  readPlaylistBank,
  readPlaylists,
  togglePlaylistBank,
  removePlaylistTrack,
  renamePlaylist,
  sortedPlaylistTracks,
  subscribePlaylists,
  type PlaylistSort,
  type PlaylistTrack,
  type SavedPlaylist,
} from '../lib/playlists'
import { isPlayed } from '../lib/crate'
import { matchesSearch, searchTokens, trackSearchText } from '../lib/search'
import { SearchField } from './SearchField'

export function PlaylistsPanel({
  loadTarget,
  onLoadTrack,
  onNote,
}: {
  loadTarget: DeckId | null
  onLoadTrack: (track: PlaylistTrack, deck: DeckId) => void
  onNote: (note: string) => void
}) {
  useSyncExternalStore(subscribePlaylists, playlistRevision, playlistRevision)
  const playlists = readPlaylists()
  const [selectedId, setSelectedId] = useState(playlists[0]?.id || '')
  const [name, setName] = useState('')
  const [rename, setRename] = useState('')
  const [sortKey, setSortKey] = useState<PlaylistSort>('custom')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [query, setQuery] = useState('')
  const selected = playlists.find((playlist) => playlist.id === selectedId) || playlists[0] || null
  const tokens = useMemo(() => searchTokens(query), [query])
  const visiblePlaylists = useMemo(() => {
    if (!tokens.length) return playlists
    return playlists.filter((playlist) => matchesSearch(playlist.name, tokens) || playlist.tracks.some((track) => matchesSearch(playlistTrackText(track), tokens)))
  }, [playlists, tokens])
  const rows = useMemo(() => {
    const list = selected ? sortedPlaylistTracks(selected.tracks, sortKey, sortDir) : []
    if (!tokens.length) return list
    return list.filter((track) => matchesSearch(playlistTrackText(track), tokens))
  }, [selected, sortKey, sortDir, tokens])

  function download() {
    const blob = new Blob([exportPlaylists()], { type: 'application/json' })
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = 'deckcraft-playlists.json'
    link.click()
    URL.revokeObjectURL(href)
  }

  return (
    <div className="yt-panel" data-testid="playlists-panel">
      <div className="yt-tools">
        <input data-testid="playlist-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="New playlist" aria-label="New playlist name" />
        <SearchField
          testId="playlist-search"
          value={query}
          onChange={setQuery}
          placeholder="Search words in any order"
          ariaLabel="Search saved playlists"
        />
        <button
          type="button"
          data-testid="playlist-create"
          onClick={() => {
            const playlist = createPlaylist(name)
            setSelectedId(playlist.id)
            setName('')
            onNote(`Created ${playlist.name}.`)
          }}
        >
          Create
        </button>
        <button type="button" data-testid="playlist-export" onClick={download}>Export JSON</button>
        <label className="file-btn">
          Import JSON
          <input
            className="sr-only"
            type="file"
            accept="application/json,.json"
            data-testid="playlist-import"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void file.text().then((text) => {
                const count = importPlaylists(text)
                onNote(`Imported ${count} playlist${count === 1 ? '' : 's'}.`)
              }).catch((reason: unknown) => onNote(reason instanceof Error ? reason.message : 'Could not import playlists.'))
            }}
          />
        </label>
      </div>
      <div className="bank-row" data-testid="playlist-bank-tiles">
        {readPlaylistBank().map((id) => {
          const playlist = playlists.find((item) => item.id === id)
          if (!playlist) return null
          return (
            <button key={id} type="button" className={selected?.id === id ? 'on' : ''} onClick={() => { setSelectedId(id); setRename(playlist.name) }}>
              {playlist.name}
            </button>
          )
        })}
      </div>
      <div className="playlist-layout">
        <div className="playlist-list" data-testid="playlist-list">
          {visiblePlaylists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              className={selected?.id === playlist.id ? 'on' : ''}
              data-testid={`playlist-${playlist.id}`}
              onClick={() => {
                setSelectedId(playlist.id)
                setRename(playlist.name)
              }}
            >
              {playlist.name}
              <small>{playlist.tracks.length}</small>
            </button>
          ))}
          {!playlists.length ? <p className="empty">Create a playlist, then add songs from YouTube Songs or the Library.</p> : null}
        </div>
        {selected ? (
          <PlaylistDetail
            playlist={selected}
            rows={rows}
            searching={tokens.length > 0}
            rename={rename || selected.name}
            sortKey={sortKey}
            sortDir={sortDir}
            loadTarget={loadTarget}
            onRename={setRename}
            onSortKey={setSortKey}
            onSortDir={setSortDir}
            onLoadTrack={onLoadTrack}
            onNote={onNote}
            onDeleted={() => setSelectedId('')}
          />
        ) : null}
      </div>
    </div>
  )
}

function playlistTrackText(track: PlaylistTrack) {
  return trackSearchText({
    title: track.title,
    artist: track.artist,
    genre: track.genre,
    decade: track.decade,
    year: track.year,
  })
}

function PlaylistDetail({
  playlist,
  rows,
  searching,
  rename,
  sortKey,
  sortDir,
  loadTarget,
  onRename,
  onSortKey,
  onSortDir,
  onLoadTrack,
  onNote,
  onDeleted,
}: {
  playlist: SavedPlaylist
  rows: PlaylistTrack[]
  searching: boolean
  rename: string
  sortKey: PlaylistSort
  sortDir: 'asc' | 'desc'
  loadTarget: DeckId | null
  onRename: (value: string) => void
  onSortKey: (value: PlaylistSort) => void
  onSortDir: (value: 'asc' | 'desc') => void
  onLoadTrack: (track: PlaylistTrack, deck: DeckId) => void
  onNote: (note: string) => void
  onDeleted: () => void
}) {
  return (
    <div className="playlist-detail">
      <div className="yt-tools">
        <input data-testid="playlist-rename" value={rename} onChange={(event) => onRename(event.target.value)} aria-label="Rename playlist" />
        <button type="button" data-testid="playlist-rename-save" onClick={() => { renamePlaylist(playlist.id, rename); onNote('Playlist renamed.') }}>Rename</button>
        <button type="button" data-testid="playlist-duplicate" onClick={() => { const copy = duplicatePlaylist(playlist.id); if (copy) onNote(`Duplicated ${copy.name}.`) }}>Duplicate</button>
        <button type="button" data-testid="playlist-delete" onClick={() => { deletePlaylist(playlist.id); onDeleted(); onNote('Playlist deleted.') }}>Delete</button>
        <button type="button" data-testid="playlist-pin" className={readPlaylistBank().includes(playlist.id) ? 'on' : ''} onClick={() => togglePlaylistBank(playlist.id)}>
          {readPlaylistBank().includes(playlist.id) ? 'Unpin Bank' : 'Pin to Bank'}
        </button>
        <label>
          Sort
          <select data-testid="playlist-sort" value={sortKey} onChange={(event) => onSortKey(event.target.value as PlaylistSort)} aria-label="Sort playlist">
            <option value="custom">Custom Order</option>
            <option value="title">Title</option>
            <option value="artist">Artist</option>
            <option value="bpm">BPM</option>
            <option value="year">Year/Decade</option>
            <option value="genre">Genre</option>
          </select>
        </label>
        <button type="button" data-testid="playlist-sort-dir" onClick={() => onSortDir(sortDir === 'asc' ? 'desc' : 'asc')}>{sortDir === 'asc' ? 'Asc' : 'Desc'}</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Song</th>
              <th>Artist</th>
              <th>BPM</th>
              <th>Year</th>
              <th>Genre</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((track) => (
              <tr key={track.key} data-testid={`playlist-track-${track.refId}`} className={isPlayed(track.key) ? 'is-played' : ''}>
                <td>{track.title}</td>
                <td>{track.artist}</td>
                <td className="num">{track.bpm ? track.bpm.toFixed(0) : '—'}</td>
                <td className="num">{track.year || track.decade || '—'}</td>
                <td>{track.genre || '—'}</td>
                <td className="actions">
                  <button type="button" data-testid={`playlist-up-${track.refId}`} disabled={sortKey !== 'custom'} onClick={() => movePlaylistTrack(playlist.id, track.key, -1)}>Move Up</button>
                  <button type="button" data-testid={`playlist-down-${track.refId}`} disabled={sortKey !== 'custom'} onClick={() => movePlaylistTrack(playlist.id, track.key, 1)}>Move Down</button>
                  <button type="button" className={loadTarget === 'A' ? 'load-deck-a is-target' : 'load-deck-a'} data-testid={`playlist-load-a-${track.refId}`} onClick={() => onLoadTrack(track, 'A')}>Load A</button>
                  <button type="button" className={loadTarget === 'B' ? 'load-deck-b is-target deck-b' : 'load-deck-b'} data-testid={`playlist-load-b-${track.refId}`} onClick={() => onLoadTrack(track, 'B')}>Load B</button>
                  <button type="button" data-testid={`playlist-remove-${track.refId}`} onClick={() => removePlaylistTrack(playlist.id, track.key)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <p className="empty">{searching ? 'No songs in this playlist match those words.' : 'This playlist is empty. Use + Playlist on a song.'}</p> : null}
      </div>
    </div>
  )
}
