import { analyzeTrack } from '../audio/analyze'
import { SONGS, renderSong, songDuration } from '../audio/synth'
import type { CueSlots, TrackSource, Waveform } from '../audio/types'
import { emptyCues } from '../audio/types'
import { buildWaveform } from '../audio/waveform'
import { encodeWav } from '../audio/wav'
import { normalizeCloudUrl, safeHttpUrl } from './cloud'
import {
  dbAllCrates,
  dbAllRecordings,
  dbAllSamples,
  dbAllTracks,
  dbDeleteRecording,
  dbDeleteSample,
  dbDeleteTrack,
  dbPutCrate,
  dbPutRecording,
  dbPutSample,
  dbPutTrack,
  type CrateRecord,
  type RecordingRecord,
  type SampleRecord,
  type TrackRecord,
} from './db'
import { readAudioTags, tagsFromFilename, type Tags } from './id3'

const AUDIO_EXT = /\.(mp3|wav|wave|m4a|aac|flac|ogg|oga|opus|aif|aiff|mp4|caf)$/i

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function hueOf(text: string) {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0
  return h % 360
}

export class Catalog {
  tracks: TrackRecord[] = []
  crates: CrateRecord[] = []
  recordings: RecordingRecord[] = []
  revision = 0
  private buffers = new Map<string, AudioBuffer>()
  private waves = new Map<string, Waveform>()
  private listeners = new Set<() => void>()

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit() {
    this.revision++
    for (const listener of this.listeners) listener()
  }

  async load() {
    const [tracks, crates, recordings] = await Promise.all([dbAllTracks(), dbAllCrates(), dbAllRecordings()])
    for (const track of tracks) {
      if (track.url && !safeHttpUrl(track.url)) {
        track.url = ''
        void dbPutTrack(track)
      }
    }
    this.tracks = tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.crates = crates
    this.recordings = recordings
    this.emit()
  }

  async savedSamples(): Promise<SampleRecord[]> {
    return dbAllSamples()
  }

  async ensureDemos(ctx: AudioContext, onProgress?: (label: string, ratio: number) => void) {
    const existing = new Set(this.tracks.filter((track) => track.source === 'builtin').map((track) => track.id))
    const missing = SONGS.filter((song) => !existing.has(song.id))
    for (let i = 0; i < missing.length; i++) {
      const song = missing[i]
      onProgress?.(`Crafting ${song.title}`, i / missing.length)
      const rendered = await renderSong(song, ctx.sampleRate, true)
      const buffer = ctx.createBuffer(2, rendered.left.length, ctx.sampleRate)
      buffer.getChannelData(0).set(rendered.left)
      buffer.getChannelData(1).set(rendered.right)
      this.buffers.set(song.id, buffer)
      this.waves.set(song.id, buildWaveform(rendered.left, rendered.right, ctx.sampleRate))
      const track: TrackRecord = {
        id: song.id,
        title: song.title,
        artist: song.artist,
        album: song.album,
        bpm: song.bpm,
        key: song.key,
        duration: songDuration(song),
        source: 'builtin',
        url: '',
        gridOffset: 0,
        cues: emptyCues(),
        mainCue: 0,
        crateId: 'demo',
        hue: song.hue,
        blob: encodeWav(rendered.left, rendered.right, ctx.sampleRate),
        addedAt: Date.now(),
      }
      await dbPutTrack(track)
      this.tracks = this.tracks.filter((item) => item.id !== track.id).concat(track)
      this.emit()
    }
    onProgress?.('Demo crate ready', 1)
    this.tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.emit()
  }

  waveFor(id: string) {
    return this.waves.get(id) || null
  }

  async materialize(ctx: AudioContext, track: TrackRecord): Promise<AudioBuffer> {
    const cached = this.buffers.get(track.id)
    if (cached) return cached
    let blob = track.blob
    if (!blob && track.url) {
      const response = await fetch(track.url)
      if (!response.ok) throw new Error(`Could not download this link (${response.status}).`)
      blob = await response.blob()
      track.blob = blob
      await dbPutTrack(track)
    }
    if (!blob) throw new Error('This library entry has no audio yet. Open the link or import the file.')
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    this.buffers.set(track.id, audio)
    const left = audio.getChannelData(0)
    const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null
    this.waves.set(track.id, buildWaveform(left, right, audio.sampleRate))
    if (!track.bpm || track.key === '—' || track.key === '') {
      const analysis = await analyzeTrack(left, right, audio.sampleRate)
      track.bpm = analysis.bpm
      track.key = analysis.key
      track.gridOffset = analysis.gridOffset
      track.duration = audio.duration
      await dbPutTrack(track)
      this.emit()
    }
    return audio
  }

  async importFiles(ctx: AudioContext, files: File[], onProgress?: (label: string, ratio: number) => void) {
    const audioFiles = files.filter((file) => AUDIO_EXT.test(file.name) || file.type.startsWith('audio/'))
    if (!audioFiles.length) throw new Error('No audio files found. Use MP3, WAV, M4A, FLAC, OGG, or AAC.')
    for (let i = 0; i < audioFiles.length; i++) {
      const file = audioFiles[i]
      onProgress?.(`Reading ${file.name}`, i / audioFiles.length)
      const tags = await readAudioTags(file).catch((): Tags => ({}))
      const fallback = tagsFromFilename(file.name)
      const audio = await ctx.decodeAudioData(await file.arrayBuffer())
      const left = audio.getChannelData(0)
      const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null
      const analysis = await analyzeTrack(left, right, audio.sampleRate)
      const track: TrackRecord = {
        id: uid('local'),
        title: tags.title || fallback.title,
        artist: tags.artist || fallback.artist,
        album: tags.album || 'Imported',
        bpm: analysis.bpm,
        key: analysis.key,
        duration: audio.duration,
        source: 'local',
        url: '',
        gridOffset: analysis.gridOffset,
        cues: emptyCues(),
        mainCue: 0,
        crateId: 'local',
        hue: hueOf(file.name),
        blob: file,
        addedAt: Date.now(),
      }
      this.buffers.set(track.id, audio)
      this.waves.set(track.id, buildWaveform(left, right, audio.sampleRate))
      await dbPutTrack(track)
      this.tracks.push(track)
      this.emit()
    }
    onProgress?.('Import complete', 1)
  }

  async importUrl(input: string, meta?: { title?: string; artist?: string; album?: string; bpm?: number; key?: string }) {
    const link = normalizeCloudUrl(input)
    if (!link) throw new Error('Enter an http(s) audio link, Google Drive file link, or OneDrive share link.')
    const track: TrackRecord = {
      id: uid('cloud'),
      title: meta?.title?.trim() || 'Linked track',
      artist: meta?.artist?.trim() || 'Unknown Artist',
      album: meta?.album?.trim() || 'Cloud',
      bpm: Number(meta?.bpm) || 0,
      key: meta?.key?.trim() || '—',
      duration: 0,
      source: link.source,
      url: link.url,
      gridOffset: 0,
      cues: emptyCues(),
      mainCue: 0,
      crateId: 'cloud',
      hue: hueOf(link.url),
      addedAt: Date.now(),
    }
    await dbPutTrack(track)
    this.tracks.push(track)
    this.emit()
    return { track, note: link.note }
  }

  async updateCues(id: string, cues: CueSlots, mainCue: number) {
    const track = this.tracks.find((item) => item.id === id)
    if (!track) return
    track.cues = cues.map((cue) => cue) as CueSlots
    track.mainCue = mainCue
    await dbPutTrack(track)
  }

  async addCrate(name: string) {
    const crate = { id: uid('crate'), name: name.trim() || 'New crate' }
    await dbPutCrate(crate)
    this.crates.push(crate)
    this.emit()
    return crate
  }

  async moveToCrate(trackId: string, crateId: string) {
    const track = this.tracks.find((item) => item.id === trackId)
    if (!track) return
    track.crateId = crateId
    await dbPutTrack(track)
    this.emit()
  }

  async removeTrack(id: string) {
    this.tracks = this.tracks.filter((track) => track.id !== id)
    this.buffers.delete(id)
    this.waves.delete(id)
    await dbDeleteTrack(id)
    this.emit()
  }

  exportCsv() {
    const header = ['Title', 'Artist', 'Album', 'BPM', 'Key', 'Duration', 'Source', 'URL', 'Crate']
    const lines = this.tracks.map((track) =>
      [track.title, track.artist, track.album, track.bpm.toFixed(2), track.key, track.duration.toFixed(2), track.source, track.url, track.crateId]
        .map(csvCell)
        .join(','),
    )
    return [header.join(','), ...lines].join('\n')
  }

  exportJson() {
    return JSON.stringify(
      this.tracks.map((track) => ({
        title: track.title,
        artist: track.artist,
        album: track.album,
        bpm: track.bpm,
        key: track.key,
        duration: track.duration,
        source: track.source,
        url: track.url,
        crate: track.crateId,
      })),
      null,
      2,
    )
  }

  async importList(text: string) {
    const trimmed = text.trim()
    if (!trimmed) throw new Error('Paste CSV or JSON first.')
    const rows = trimmed.startsWith('[') || trimmed.startsWith('{') ? parseJsonList(trimmed) : parseCsv(trimmed)
    if (!rows.length) throw new Error('No tracks found in that file.')
    for (const row of rows) {
      const link = row.url ? normalizeCloudUrl(row.url) : null
      const source = (link?.source || row.source || 'url') as TrackSource
      const track: TrackRecord = {
        id: uid('list'),
        title: row.title || 'Untitled',
        artist: row.artist || 'Unknown Artist',
        album: row.album || 'Imported list',
        bpm: Number(row.bpm) || 0,
        key: row.key || '—',
        duration: Number(row.duration) || 0,
        source: link ? source : 'url',
        url: link?.url || '',
        gridOffset: 0,
        cues: emptyCues(),
        mainCue: 0,
        crateId: row.crate || 'cloud',
        hue: hueOf(row.title || row.url || 'track'),
        addedAt: Date.now(),
      }
      await dbPutTrack(track)
      this.tracks.push(track)
    }
    this.emit()
    return rows.length
  }

  async saveRecording(name: string, blob: Blob, duration: number) {
    const recording: RecordingRecord = {
      id: uid('rec'),
      name,
      createdAt: Date.now(),
      duration,
      mime: blob.type || 'audio/wav',
      blob,
      bytes: blob.size,
    }
    await dbPutRecording(recording)
    this.recordings.unshift(recording)
    this.emit()
    return recording
  }

  async renameRecording(id: string, name: string) {
    const recording = this.recordings.find((item) => item.id === id)
    if (!recording) return
    recording.name = name.trim() || recording.name
    await dbPutRecording(recording)
    this.emit()
  }

  async deleteRecording(id: string) {
    this.recordings = this.recordings.filter((item) => item.id !== id)
    await dbDeleteRecording(id)
    this.emit()
  }

  async saveSample(sample: SampleRecord) {
    await dbPutSample(sample)
  }

  async deleteSample(slot: number) {
    await dbDeleteSample(slot)
  }
}

function csvCell(value: string | number) {
  const text = String(value ?? '')
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

function parseCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim())
  if (!lines.length) return []
  const headers = splitCsv(lines[0]).map((cell) => cell.trim().toLowerCase())
  return lines.slice(1).map((line) => {
    const cells = splitCsv(line)
    const row: Record<string, string> = {}
    headers.forEach((header, index) => {
      row[header] = cells[index] || ''
    })
    return {
      title: row.title || row.song || row.name || '',
      artist: row.artist || '',
      album: row.album || '',
      bpm: row.bpm || '',
      key: row.key || row.camelot || '',
      duration: row.duration || '',
      source: row.source || '',
      url: row.url || row.link || '',
      crate: row.crate || '',
    }
  })
}

function splitCsv(line: string) {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted && char === '"' && line[i + 1] === '"') {
      current += '"'
      i++
    } else if (char === '"') quoted = !quoted
    else if (char === ',' && !quoted) {
      cells.push(current)
      current = ''
    } else current += char
  }
  cells.push(current)
  return cells
}

function parseJsonList(text: string) {
  const data = JSON.parse(text) as unknown
  const list = Array.isArray(data) ? data : []
  return list.map((item) => {
    const row = item as Record<string, unknown>
    return {
      title: String(row.title || row.song || ''),
      artist: String(row.artist || ''),
      album: String(row.album || ''),
      bpm: String(row.bpm || ''),
      key: String(row.key || ''),
      duration: String(row.duration || ''),
      source: String(row.source || ''),
      url: String(row.url || row.link || ''),
      crate: String(row.crate || row.crateId || ''),
    }
  })
}
