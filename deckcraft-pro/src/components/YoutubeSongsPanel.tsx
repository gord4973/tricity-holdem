import { useEffect, useMemo, useState } from 'react'
import { formatClock } from '../audio/camelot'
import type { DeckId } from '../audio/types'
import { dbPutYoutubeLink, dbYoutubeLinkIds } from '../lib/db'
import {
  addPlaylistTrack,
  createPlaylist,
  readPlaylists,
  youtubePlaylistTrack,
} from '../lib/playlists'
import {
  filterYoutubeSongs,
  loadYoutubeCatalog,
  safeYoutubeSearchUrl,
  sortYoutubeSongs,
  type BpmBand,
  type YoutubeSong,
  type YoutubeSort,
} from '../lib/youtubeCatalog'
import { parseYoutubeVideoId, saveYoutubeVideoId } from '../lib/youtubeIds'
import { isPlayed, toggleTag, trackKey } from '../lib/crate'
import { SearchField } from './SearchField'

const PAGE = 50
const DECADES = ['1970s', '1980s', '1990s', '2000s', '2010s', '2020s']

export function YoutubeSongsPanel({
  loadTarget,
  onLoad,
  onNote,
}: {
  loadTarget: DeckId | null
  onLoad: (song: YoutubeSong, deck: DeckId) => void
  onNote: (note: string) => void
}) {
  const [songs, setSongs] = useState<YoutubeSong[]>([])
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [chip, setChip] = useState<'all' | 'top500' | 'crowd'>('all')
  const [decade, setDecade] = useState('all')
  const [genre, setGenre] = useState('all')
  const [bpm, setBpm] = useState<BpmBand>('all')
  const [sortKey, setSortKey] = useState<YoutubeSort>('rank')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [page, setPage] = useState(0)
  const [linked, setLinked] = useState<Set<string>>(new Set())
  const [playlistSong, setPlaylistSong] = useState<YoutubeSong | null>(null)
  const [paste, setPaste] = useState('')

  useEffect(() => {
    void loadYoutubeCatalog()
      .then(setSongs)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'YouTube Songs could not load.'))
    void dbYoutubeLinkIds().then((ids) => setLinked(new Set(ids))).catch(() => setLinked(new Set()))
  }, [])

  const genres = useMemo(() => Array.from(new Set(songs.map((song) => song.genre).filter(Boolean))).sort(), [songs])
  const decades = useMemo(() => {
    const found = new Set(songs.map((song) => song.decade).filter(Boolean))
    return [...DECADES.filter((item) => found.has(item)), ...Array.from(found).filter((item) => !DECADES.includes(item)).sort()]
  }, [songs])

  const rows = useMemo(() => {
    const filtered = filterYoutubeSongs(songs, query, chip, decade, genre, bpm)
    return sortYoutubeSongs(filtered, sortKey, sortDir)
  }, [songs, query, chip, decade, genre, bpm, sortKey, sortDir])

  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const safePage = Math.min(page, pages - 1)
  const visible = rows.slice(safePage * PAGE, safePage * PAGE + PAGE)

  useEffect(() => {
    setPage(0)
  }, [query, chip, decade, genre, bpm, sortKey, sortDir])

  async function linkFile(song: YoutubeSong, file: File) {
    await dbPutYoutubeLink({ songId: song.id, name: file.name, blob: file, addedAt: Date.now() })
    setLinked((current) => new Set(current).add(song.id))
    onNote(`Linked ${file.name} to ${song.title}. Future loads use the full deck engine.`)
  }

  return (
    <div className="yt-panel" data-testid="youtube-panel">
      <div className="yt-tools">
        <SearchField
          testId="youtube-search"
          value={query}
          onChange={setQuery}
          placeholder="Search words in any order"
          ariaLabel="Search YouTube Songs"
        />
        <label>
          Sort
          <select data-testid="youtube-sort" value={sortKey} onChange={(event) => setSortKey(event.target.value as YoutubeSort)} aria-label="Sort YouTube Songs">
            <option value="rank">Rank</option>
            <option value="title">Title</option>
            <option value="artist">Artist</option>
            <option value="bpm">BPM</option>
            <option value="year">Year</option>
          </select>
        </label>
        <button type="button" data-testid="youtube-sort-dir" onClick={() => setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))}>
          {sortDir === 'asc' ? 'Asc' : 'Desc'}
        </button>
        <p data-testid="youtube-count">{songs.length ? `${rows.length.toLocaleString()} of ${songs.length.toLocaleString()} songs` : 'Loading songs…'}</p>
      </div>
      <div className="source-chips" role="group" aria-label="YouTube song filters">
        <button type="button" className={chip === 'all' && decade === 'all' && genre === 'all' && bpm === 'all' ? 'on' : ''} data-testid="youtube-filter-all" onClick={() => { setChip('all'); setDecade('all'); setGenre('all'); setBpm('all') }}>All</button>
        <button type="button" className={chip === 'top500' ? 'on' : ''} data-testid="youtube-filter-top500" onClick={() => setChip(chip === 'top500' ? 'all' : 'top500')}>Top 500</button>
        <button type="button" className={chip === 'crowd' ? 'on' : ''} data-testid="youtube-filter-crowd" onClick={() => setChip(chip === 'crowd' ? 'all' : 'crowd')}>Crowd Pleasers</button>
        {decades.map((item) => (
          <button key={item} type="button" className={decade === item ? 'on' : ''} data-testid={`youtube-decade-${item}`} onClick={() => setDecade(decade === item ? 'all' : item)}>{item}</button>
        ))}
        {genres.map((item) => (
          <button key={item} type="button" className={genre === item ? 'on' : ''} onClick={() => setGenre(genre === item ? 'all' : item)}>{item}</button>
        ))}
        <button type="button" className={bpm === 'lt100' ? 'on' : ''} onClick={() => setBpm(bpm === 'lt100' ? 'all' : 'lt100')}>&lt;100</button>
        <button type="button" className={bpm === '100-119' ? 'on' : ''} onClick={() => setBpm(bpm === '100-119' ? 'all' : '100-119')}>100–119</button>
        <button type="button" className={bpm === '120-135' ? 'on' : ''} data-testid="youtube-bpm-120" onClick={() => setBpm(bpm === '120-135' ? 'all' : '120-135')}>120–135</button>
        <button type="button" className={bpm === '136' ? 'on' : ''} onClick={() => setBpm(bpm === '136' ? 'all' : '136')}>136+</button>
      </div>
      <div className="yt-paste">
        <input
          data-testid="youtube-paste"
          value={paste}
          onChange={(event) => setPaste(event.target.value)}
          placeholder="Paste YouTube URL / Video ID"
          aria-label="Paste YouTube URL or Video ID"
        />
        <button
          type="button"
          data-testid="youtube-find"
          onClick={() => {
            const song = visible[0] || rows[0]
            const href = song ? safeYoutubeSearchUrl(song.youtubeSearchUrl) : ''
            if (href) window.open(href, '_blank', 'noopener,noreferrer')
            else onNote('Search a song first, then Find on YouTube.')
          }}
        >
          Find on YouTube
        </button>
        <button
          type="button"
          onClick={() => {
            const song = rows.length === 1 ? rows[0] : null
            const videoId = parseYoutubeVideoId(paste)
            if (!song || !videoId) {
              onNote('Search until one song is showing, then paste its YouTube URL or video id.')
              return
            }
            saveYoutubeVideoId(song.id, videoId)
            onNote(`Saved the YouTube video for ${song.title}.`)
          }}
        >
          Save video for this song
        </button>
      </div>
      {error ? <p className="note">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Song</th>
              <th>Artist</th>
              <th>Year</th>
              <th>Genre</th>
              <th>BPM</th>
              <th>Time</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((song) => {
              const href = safeYoutubeSearchUrl(song.youtubeSearchUrl)
              return (
                <tr key={song.id} data-testid={`youtube-song-${song.id}`} className={isPlayed(trackKey('youtube', song.id)) ? 'is-played' : ''}>
                  <td className="num">{song.rank}</td>
                  <td>{song.title}{linked.has(song.id) ? ' · Linked file' : ''}</td>
                  <td>{song.artist}</td>
                  <td className="num">{song.chartYear || song.decade || '—'}</td>
                  <td>{song.genre || '—'}</td>
                  <td className="num">{song.bpm ? song.bpm.toFixed(0) : '—'}</td>
                  <td className="num">{song.durationSec ? formatClock(song.durationSec) : '—'}</td>
                  <td className="actions">
                    <button type="button" className={loadTarget === 'A' ? 'load-deck-a is-target' : 'load-deck-a'} data-testid={`youtube-load-a-${song.id}`} onClick={() => onLoad(song, 'A')}>Load A</button>
                    <button type="button" className={loadTarget === 'B' ? 'load-deck-b is-target deck-b' : 'load-deck-b'} data-testid={`youtube-load-b-${song.id}`} onClick={() => onLoad(song, 'B')}>Load B</button>
                    <button type="button" data-testid={`youtube-playlist-${song.id}`} onClick={() => setPlaylistSong(song)}>+ Playlist</button>
                    <button type="button" data-testid={`youtube-tag-${song.id}`} onClick={() => toggleTag({ key: trackKey('youtube', song.id), kind: 'youtube', refId: song.id, title: song.title, artist: song.artist, bpm: song.bpm })}>Up Next</button>
                    {href ? <a data-testid={`youtube-link-${song.id}`} href={href} target="_blank" rel="noopener noreferrer">YouTube</a> : null}
                    <label className="file-btn">
                      Link Local File
                      <input
                        className="sr-only"
                        type="file"
                        accept="audio/*,.mp3,.wav,.m4a,.flac"
                        data-testid={`youtube-link-file-${song.id}`}
                        onChange={(event) => {
                          const file = event.target.files?.[0]
                          event.target.value = ''
                          if (file) void linkFile(song, file).catch((reason: unknown) => onNote(reason instanceof Error ? reason.message : 'Could not link that file.'))
                        }}
                      />
                    </label>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!visible.length && songs.length ? <p className="empty">No YouTube songs match those filters.</p> : null}
      </div>
      <div className="yt-pages">
        <button type="button" data-testid="youtube-prev" disabled={safePage <= 0} onClick={() => setPage(safePage - 1)}>Previous</button>
        <span data-testid="youtube-page">Page {safePage + 1} of {pages}</span>
        <button type="button" data-testid="youtube-next" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)}>Next</button>
      </div>
      {playlistSong ? (
        <PlaylistPick
          song={playlistSong}
          onClose={() => setPlaylistSong(null)}
          onNote={onNote}
        />
      ) : null}
    </div>
  )
}

function PlaylistPick({ song, onClose, onNote }: { song: YoutubeSong; onClose: () => void; onNote: (note: string) => void }) {
  const playlists = readPlaylists()
  const [name, setName] = useState('')
  return (
    <form
      className="modal"
      onSubmit={(event) => {
        event.preventDefault()
        const playlist = createPlaylist(name)
        addPlaylistTrack(playlist.id, youtubePlaylistTrack(song))
        onNote(`Added ${song.title} to ${playlist.name}.`)
        onClose()
      }}
    >
      <h3>Add to playlist</h3>
      <p>{song.title} · {song.artist}</p>
      <div className="od-actions">
        {playlists.map((playlist) => (
          <button
            key={playlist.id}
            type="button"
            onClick={() => {
              addPlaylistTrack(playlist.id, youtubePlaylistTrack(song))
              onNote(`Added ${song.title} to ${playlist.name}.`)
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