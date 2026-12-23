import { useSyncExternalStore } from 'react'
import type { DeckId } from '../audio/types'
import { catalog } from '../studio'
import { clearTagList, crateRevision, readHistory, readTagList, resetPlayed, subscribeCrate, type CrateRef } from '../lib/crate'
import { createPlaylist, addPlaylistTrack } from '../lib/playlists'
import { loadYoutubeCatalog } from '../lib/youtubeCatalog'

export function CratePanel({
  mode,
  onLoadTrack,
  onLoadYoutube,
}: {
  mode: 'tags' | 'history'
  onLoadTrack: (track: ReturnType<typeof catalog.tracks.find> extends infer T ? NonNullable<T> : never, deck: DeckId) => void
  onLoadYoutube: (songId: string, deck: DeckId) => void
}) {
  useSyncExternalStore(subscribeCrate, crateRevision, crateRevision)
  const rows = mode === 'tags' ? readTagList() : readHistory()
  return (
    <div className="yt-panel" data-testid={mode === 'tags' ? 'tag-list' : 'history-list'}>
      <div className="yt-tools">
        {mode === 'tags' ? (
          <>
            <button type="button" data-testid="tag-save" onClick={() => saveTags()}>Save as playlist</button>
            <button type="button" onClick={() => clearTagList()}>Clear Tag List</button>
          </>
        ) : (
          <button type="button" data-testid="reset-played" onClick={() => resetPlayed()}>Reset played</button>
        )}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Song</th><th>Artist</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.key}-${'playedAt' in row ? row.playedAt : ''}`} className="is-played">
                <td>{row.title}</td>
                <td>{row.artist}</td>
                <td className="actions">
                  <button type="button" className="load-deck-a" onClick={() => void load(row, 'A', onLoadTrack, onLoadYoutube)}>Load A</button>
                  <button type="button" className="load-deck-b" onClick={() => void load(row, 'B', onLoadTrack, onLoadYoutube)}>Load B</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <p className="empty">{mode === 'tags' ? 'Tag songs with Up Next.' : 'Tracks played for a minute appear here.'}</p> : null}
      </div>
    </div>
  )
}

function saveTags() {
  const playlist = createPlaylist('Up Next')
  for (const track of readTagList()) {
    addPlaylistTrack(playlist.id, {
      key: track.key,
      kind: track.kind,
      refId: track.refId,
      title: track.title,
      artist: track.artist,
      bpm: track.bpm,
      year: null,
      decade: '',
      genre: '',
    })
  }
}

async function load(
  row: CrateRef,
  deck: DeckId,
  onLoadTrack: (track: NonNullable<ReturnType<typeof catalog.tracks.find>>, deck: DeckId) => void,
  onLoadYoutube: (songId: string, deck: DeckId) => void,
) {
  if (row.kind === 'track') {
    const track = catalog.tracks.find((item) => item.id === row.refId)
    if (track) onLoadTrack(track, deck)
    return
  }
  onLoadYoutube(row.refId, deck)
  void loadYoutubeCatalog()
}
