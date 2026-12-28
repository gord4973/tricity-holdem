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
  dbDeleteTracks,
  dbPutCrate,
  dbPutTracks,
  dbPutRecording,
  dbPutSample,
  dbPutTrack,
  type CrateRecord,
  type RecordingRecord,
  type SampleRecord,
  type TrackRecord,
} from './db'
import { readAudioTags, tagsFromFilename, type Tags } from './id3'
import {
  applyDriveMetadataToIndex,
  loadDriveMetadata,
  mergeDriveMetadata,
  downloadDriveFile,
  driveFileIdFromUrl,
  drivePathFallback,
  fileFromGdriveFolder,
  gdriveFolderId,
  listDriveMusic,
  loadHostDriveConfig,
  readDriveIndex,
  restoreGdriveSettings,
  scanGdriveFolder,
  writeDriveIndex,
  type DriveAudio,
  type DriveLinkedFile,
  type DriveScanProgress,
} from './gdrive'
import {
  fileFromLinkedFolder,
  freshDownloadUrl,
  listGraphMusic,
  pathFallback,
  scanLinkedFolder,
  stableId,
  type GraphAudio,
  type LinkedFile,
} from './onedrive'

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
  private hostDriveBoot: Promise<{ justApplied: boolean; apiKey: string; folderId: string }> | null = null
  private driveMetadataHydrate: Promise<void> | null = null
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
    await this.ensureCrate('onedrive', 'OneDrive Music')
    await this.ensureCrate('gdrive', 'Google Drive')
    this.emit()
  }

  private async ensureCrate(id: string, name: string) {
    const existing = this.crates.find((crate) => crate.id === id)
    if (existing) {
      if (existing.name !== name) {
        existing.name = name
        await dbPutCrate(existing)
      }
      return
    }
    const crate = { id, name }
    await dbPutCrate(crate)
    this.crates.push(crate)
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
    let persistBlob = false
    if (!blob && track.source === 'gdrive' && track.graphId) {
      blob = await downloadDriveFile(track.graphId)
    } else if (!blob && track.relPath) {
      blob = track.source === 'gdrive'
        ? await fileFromGdriveFolder(track.relPath)
        : await fileFromLinkedFolder(track.relPath)
    } else if (!blob && track.graphId) {
      blob = await this.graphBlob(track.graphId)
    } else if (!blob && track.source === 'google-drive') {
      const fileId = driveFileIdFromUrl(track.url || '')
      if (fileId) blob = await downloadDriveFile(fileId)
    }
    if (!blob && track.url && track.source !== 'gdrive') {
      const safe = safeHttpUrl(track.url)
      if (!safe) throw new Error('This library entry has a blocked link.')
      const response = await fetch(safe)
      if (!response.ok) throw new Error(`Could not download this link (${response.status}).`)
      blob = await response.blob()
      persistBlob = true
    }
    if (!blob) throw new Error('This library entry has no audio yet. Open the link or import the file.')
    if (persistBlob) {
      track.blob = blob
      await dbPutTrack(track)
    }
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    this.buffers.set(track.id, audio)
    const left = audio.getChannelData(0)
    const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null
    this.waves.set(track.id, buildWaveform(left, right, audio.sampleRate))
    if (!track.duration && audio.duration) track.duration = audio.duration
    if (!track.bpm || track.key === '—' || track.key === '') {
      const analysis = await analyzeTrack(left, right, audio.sampleRate)
      track.bpm = track.bpm || analysis.bpm
      track.key = analysis.key
      track.gridOffset = analysis.gridOffset
      track.duration = audio.duration
    }
    if (track.source === 'gdrive' && track.graphId) await this.persistDriveAnalysis(track)
    else if (track.bpm) await dbPutTrack(track)
    this.emit()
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

  async importOnedriveFiles(ctx: AudioContext | null, files: File[], onProgress?: (label: string, ratio: number) => void) {
    const audioFiles = files.filter((file) => AUDIO_EXT.test(file.name) || file.type.startsWith('audio/'))
    if (!audioFiles.length) throw new Error('No audio files found. Use MP3, WAV, M4A, FLAC, OGG, or AAC.')
    await this.ensureCrate('onedrive', 'OneDrive Music')
    let added = 0
    for (let i = 0; i < audioFiles.length; i++) {
      const file = audioFiles[i]
      onProgress?.(`Reading ${file.name}`, i / audioFiles.length)
      const rel = file.webkitRelativePath || file.name
      const id = stableId('odf', `${file.name}:${file.size}`)
      if (this.tracks.some((track) => track.id === id)) continue
      const tags = await readAudioTags(file).catch((): Tags => ({}))
      const fallback = pathFallback(rel)
      const named = tagsFromFilename(file.name)
      const track = this.blankTrack({
        id,
        title: tags.title || (named.artist !== 'Unknown Artist' ? named.title : fallback.title),
        artist: tags.artist || (named.artist !== 'Unknown Artist' ? named.artist : fallback.artist),
        album: tags.album || fallback.album,
        source: 'onedrive',
        blob: file,
      })
      if (ctx) await this.fillAnalysis(ctx, track, file)
      await dbPutTrack(track)
      this.tracks.push(track)
      added++
      this.emit()
    }
    this.tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.emit()
    onProgress?.('OneDrive import complete', 1)
    return added
  }

  async importGdriveFiles(ctx: AudioContext | null, files: File[], onProgress?: (label: string, ratio: number) => void) {
    const audioFiles = files.filter((file) => AUDIO_EXT.test(file.name) || file.type.startsWith('audio/'))
    if (!audioFiles.length) throw new Error('No audio files found. Use MP3, WAV, M4A, FLAC, OGG, or AAC.')
    await this.ensureCrate('gdrive', 'Google Drive')
    let added = 0
    for (let i = 0; i < audioFiles.length; i++) {
      const file = audioFiles[i]
      onProgress?.(`Reading ${file.name}`, i / audioFiles.length)
      const rel = file.webkitRelativePath || file.name
      const id = stableId('gdf', `${file.name}:${file.size}`)
      if (this.tracks.some((track) => track.id === id)) continue
      const tags = await readAudioTags(file).catch((): Tags => ({}))
      const fallback = drivePathFallback(rel)
      const named = tagsFromFilename(file.name)
      const track = this.blankTrack({
        id,
        title: tags.title || (named.artist !== 'Unknown Artist' ? named.title : fallback.title),
        artist: tags.artist || (named.artist !== 'Unknown Artist' ? named.artist : fallback.artist),
        album: tags.album || fallback.album,
        source: 'gdrive',
        crateId: 'gdrive',
        blob: file,
      })
      if (ctx) await this.fillAnalysis(ctx, track, file)
      await dbPutTrack(track)
      this.tracks.push(track)
      added++
      this.emit()
    }
    this.tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.emit()
    onProgress?.('Google Drive import complete', 1)
    return added
  }

  async syncGdriveFolder(ctx: AudioContext | null, onProgress?: (label: string, ratio: number) => void) {
    await this.ensureCrate('gdrive', 'Google Drive')
    const files = await scanGdriveFolder((label) => onProgress?.(label, 0.2))
    let added = 0
    let updated = 0
    for (let i = 0; i < files.length; i++) {
      const item = files[i]
      onProgress?.(`Cataloging ${item.path}`, 0.2 + (i / Math.max(1, files.length)) * 0.6)
      const result = await this.upsertGdriveLinked(item)
      if (result === 'added') added++
      if (result === 'updated') updated++
    }
    this.tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.emit()
    if (ctx) void this.analyzePending(ctx, (label, ratio) => onProgress?.(label, 0.8 + ratio * 0.2))
    onProgress?.(`Google Drive folder synced. ${added} new, ${updated} updated.`, 1)
    return { added, updated, total: files.length }
  }

  async syncDriveMusic(
    onProgress?: (progress: DriveScanProgress) => void,
    options?: { refresh?: boolean; signal?: AbortSignal },
  ) {
    await this.ensureCrate('gdrive', 'Google Drive')
    const folderId = gdriveFolderId()
    if (!folderId) throw new Error('Save a Google Drive folder link or folder id first.')
    if (!options?.refresh) {
      const cached = await applyDriveMetadataToIndex(folderId, options?.signal) || await readDriveIndex(folderId)
      if (cached?.tracks.length) {
        onProgress?.({
          foldersScanned: 0,
          tracksFound: cached.tracks.length,
          label: `Loaded ${cached.tracks.length} cached songs`,
        })
        const result = await this.applyDriveIndex(cached.tracks, options?.signal)
        return { ...result, total: cached.tracks.length, cached: true, scannedAt: cached.scannedAt }
      }
    }
    const files = await listDriveMusic(onProgress, options?.signal)
    if (options?.signal?.aborted) throw new DOMException('Google Drive scan cancelled.', 'AbortError')
    await writeDriveIndex(folderId, files)
    const result = await this.applyDriveIndex(files, options?.signal)
    onProgress?.({
      foldersScanned: 0,
      tracksFound: files.length,
      label: `Google Drive index ready. ${result.added} new, ${result.updated} updated.`,
    })
    return { ...result, total: files.length, cached: false, scannedAt: Date.now() }
  }

  bootstrapHostDrive() {
    if (!this.hostDriveBoot) this.hostDriveBoot = this.runHostDriveBootstrap()
    return this.hostDriveBoot
  }

  private async runHostDriveBootstrap() {
    await this.load().catch(() => undefined)
    const applied = await loadHostDriveConfig()
    void this.hydrateCachedDriveMetadata()
    if (!applied.justApplied) return applied
    const folderId = gdriveFolderId()
    const cached = folderId ? await readDriveIndex(folderId) : null
    const listed = this.tracks.some((track) => (track.source === 'gdrive' || track.source === 'google-drive') && track.graphId)
    if (cached?.tracks.length || listed) {
      if (cached?.tracks.length) await this.loadCachedDriveMusic()
      return applied
    }
    void this.syncDriveMusic().catch(() => undefined)
    return applied
  }

  async loadCachedDriveMusic() {
    const folderId = gdriveFolderId()
    if (!folderId) return null
    const cached = await readDriveIndex(folderId)
    if (!cached) return null
    await this.ensureCrate('gdrive', 'Google Drive')
    const result = await this.applyDriveIndex(cached.tracks)
    void this.hydrateCachedDriveMetadata()
    return { ...result, total: cached.tracks.length, scannedAt: cached.scannedAt }
  }

  hydrateCachedDriveMetadata() {
    if (!this.driveMetadataHydrate) {
      this.driveMetadataHydrate = this.runDriveMetadataHydrate().finally(() => {
        this.driveMetadataHydrate = null
      })
    }
    return this.driveMetadataHydrate
  }

  private async runDriveMetadataHydrate() {
    await restoreGdriveSettings()
    const folderId = gdriveFolderId()
    if (!folderId) return
    const cached = await readDriveIndex(folderId)
    const files = cached?.tracks?.length
      ? cached.tracks
      : this.tracks
        .filter((track) => track.source === 'gdrive' && track.graphId)
        .map((track) => ({
          id: track.graphId || '',
          name: track.relPath?.split('/').pop() || track.title,
          path: track.relPath || '',
          title: track.title,
          artist: track.artist,
          duration: track.duration || undefined,
          bpm: track.bpm || undefined,
        }))
    if (!files.length) return
    const missing = files.some((file) => !file.bpm || !file.duration)
      || this.tracks.some((track) => track.source === 'gdrive' && track.graphId && (!track.bpm || !track.duration))
    if (!missing) return
    const metadata = await loadDriveMetadata(folderId)
    if (!metadata) return
    mergeDriveMetadata(files, metadata)
    if (cached) await writeDriveIndex(folderId, files)
    await this.ensureCrate('gdrive', 'Google Drive')
    await this.applyDriveIndex(files)
  }

  async analyzeDriveTracks(
    ctx: AudioContext,
    onProgress?: (done: number, total: number, title: string) => void,
    signal?: AbortSignal,
  ) {
    const pending = this.tracks.filter((track) => track.source === 'gdrive' && track.graphId && (!track.duration || !track.bpm))
    let done = 0
    for (const track of pending) {
      if (signal?.aborted) throw new DOMException('Google Drive analysis cancelled.', 'AbortError')
      onProgress?.(done, pending.length, track.title)
      try {
        const blob = await downloadDriveFile(track.graphId || '')
        await this.fillAnalysis(ctx, track, blob, false)
        await this.persistDriveAnalysis(track)
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error
      }
      done += 1
      onProgress?.(done, pending.length, track.title)
    }
    return { analyzed: done, total: pending.length }
  }

  async persistDriveAnalysis(track: TrackRecord) {
    await dbPutTrack(track)
    if (track.source !== 'gdrive' || !track.graphId) return
    const folderId = gdriveFolderId()
    const index = await readDriveIndex(folderId)
    if (!index) return
    const row = index.tracks.find((item) => item.id === track.graphId)
    if (!row) return
    if (track.duration) row.duration = track.duration
    if (track.bpm) row.bpm = track.bpm
    if (track.title) row.title = track.title
    if (track.artist) row.artist = track.artist
    await writeDriveIndex(folderId, index.tracks)
    this.emit()
  }

  async syncLinkedFolder(ctx: AudioContext | null, onProgress?: (label: string, ratio: number) => void) {
    await this.ensureCrate('onedrive', 'OneDrive Music')
    const files = await scanLinkedFolder((label) => onProgress?.(label, 0.2))
    let added = 0
    let updated = 0
    for (let i = 0; i < files.length; i++) {
      const item = files[i]
      onProgress?.(`Cataloging ${item.path}`, 0.2 + (i / Math.max(1, files.length)) * 0.6)
      const result = await this.upsertLinked(item)
      if (result === 'added') added++
      if (result === 'updated') updated++
    }
    this.tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.emit()
    if (ctx) void this.analyzePending(ctx, (label, ratio) => onProgress?.(label, 0.8 + ratio * 0.2))
    onProgress?.(`OneDrive folder synced. ${added} new, ${updated} updated.`, 1)
    return { added, updated, total: files.length }
  }

  async syncGraphMusic(ctx: AudioContext | null, onProgress?: (label: string, ratio: number) => void) {
    await this.ensureCrate('onedrive', 'OneDrive Music')
    const files = await listGraphMusic((label) => onProgress?.(label, 0.2))
    let added = 0
    let updated = 0
    for (let i = 0; i < files.length; i++) {
      onProgress?.(`Cataloging ${files[i].path}`, 0.2 + (i / Math.max(1, files.length)) * 0.7)
      const result = await this.upsertGraph(files[i])
      if (result === 'added') added++
      if (result === 'updated') updated++
    }
    this.tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.emit()
    if (ctx) void this.analyzePending(ctx)
    onProgress?.(`OneDrive cloud synced. ${added} new, ${updated} updated.`, 1)
    return { added, updated, total: files.length }
  }

  async analyzePending(ctx: AudioContext, onProgress?: (label: string, ratio: number) => void) {
    const pending = this.tracks.filter((track) => {
      if (track.source === 'gdrive' && track.graphId) return false
      return (track.relPath || track.graphId) && (!track.bpm || !track.key || track.key === '—')
    })
    for (let i = 0; i < pending.length; i++) {
      const track = pending[i]
      onProgress?.(`Analyzing ${track.title}`, i / Math.max(1, pending.length))
      try {
        const blob = track.relPath
          ? (track.source === 'gdrive' ? await fileFromGdriveFolder(track.relPath) : await fileFromLinkedFolder(track.relPath))
          : await this.graphBlob(track.graphId || '')
        await this.fillAnalysis(ctx, track, blob, false)
        await dbPutTrack(track)
        this.emit()
      } catch {
        /* keep the catalog row even if this file cannot be decoded yet */
      }
    }
    onProgress?.('Library analysis complete', 1)
  }

  private async upsertLinked(item: LinkedFile) {
    const id = stableId('od', item.path)
    const existing = this.tracks.find((track) => track.id === id || (track.source === 'onedrive' && track.relPath === item.path))
    const tags = await readAudioTags(item.file).catch((): Tags => ({}))
    const fallback = pathFallback(item.path)
    const named = tagsFromFilename(item.name)
    const title = tags.title || (named.artist !== 'Unknown Artist' ? named.title : fallback.title)
    const artist = tags.artist || (named.artist !== 'Unknown Artist' ? named.artist : fallback.artist)
    const album = tags.album || fallback.album
    if (existing) {
      existing.title = title
      existing.artist = artist
      existing.album = album
      existing.relPath = item.path
      existing.source = 'onedrive'
      existing.crateId = existing.crateId || 'onedrive'
      existing.blob = undefined
      await dbPutTrack(existing)
      return 'updated' as const
    }
    if (this.tracks.some((track) => track.source === 'onedrive' && track.title === title && track.artist === artist && track.album === album)) {
      return 'skipped' as const
    }
    const track = this.blankTrack({ id, title, artist, album, source: 'onedrive', relPath: item.path })
    await dbPutTrack(track)
    this.tracks.push(track)
    this.emit()
    return 'added' as const
  }

  private async upsertGraph(item: GraphAudio) {
    const id = `og-${item.id}`
    const existing = this.tracks.find((track) => track.id === id || ((track.source === 'onedrive' || track.source === 'onedrive-cloud') && track.graphId === item.id))
    const fallback = pathFallback(item.path)
    const named = tagsFromFilename(item.name)
    const title = named.artist !== 'Unknown Artist' ? named.title : fallback.title
    const artist = named.artist !== 'Unknown Artist' ? named.artist : fallback.artist
    const album = fallback.album
    const url = item.webUrl
    if (existing) {
      existing.title = existing.title && existing.title !== fallback.title ? existing.title : title
      existing.artist = existing.artist && existing.artist !== 'Unknown Artist' ? existing.artist : artist
      existing.album = existing.album && existing.album !== 'OneDrive Music' ? existing.album : album
      existing.graphId = item.id
      existing.source = 'onedrive-cloud'
      existing.url = url
      existing.blob = undefined
      await dbPutTrack(existing)
      return 'updated' as const
    }
    if (this.tracks.some((track) => (track.source === 'onedrive' || track.source === 'onedrive-cloud') && track.title === title && track.artist === artist)) {
      return 'skipped' as const
    }
    const track = this.blankTrack({ id, title, artist, album, source: 'onedrive-cloud', graphId: item.id, url })
    await dbPutTrack(track)
    this.tracks.push(track)
    this.emit()
    return 'added' as const
  }

  private async upsertGdriveLinked(item: DriveLinkedFile) {
    const id = stableId('gd', item.path)
    const existing = this.tracks.find((track) => track.id === id || (track.source === 'gdrive' && track.relPath === item.path))
    const tags = await readAudioTags(item.file).catch((): Tags => ({}))
    const fallback = drivePathFallback(item.path)
    const named = tagsFromFilename(item.name)
    const title = tags.title || (named.artist !== 'Unknown Artist' ? named.title : fallback.title)
    const artist = tags.artist || (named.artist !== 'Unknown Artist' ? named.artist : fallback.artist)
    const album = tags.album || fallback.album
    if (existing) {
      existing.title = title
      existing.artist = artist
      existing.album = album
      existing.relPath = item.path
      existing.source = 'gdrive'
      existing.crateId = existing.crateId || 'gdrive'
      existing.blob = undefined
      await dbPutTrack(existing)
      return 'updated' as const
    }
    if (this.tracks.some((track) => track.source === 'gdrive' && track.title === title && track.artist === artist && track.album === album)) {
      return 'skipped' as const
    }
    const track = this.blankTrack({ id, title, artist, album, source: 'gdrive', crateId: 'gdrive', relPath: item.path })
    await dbPutTrack(track)
    this.tracks.push(track)
    this.emit()
    return 'added' as const
  }

  private async applyDriveIndex(files: DriveAudio[], signal?: AbortSignal) {
    const byGraph = new Map(this.tracks.filter((track) => track.source === 'gdrive' && track.graphId).map((track) => [track.graphId || '', track]))
    const writes: TrackRecord[] = []
    let added = 0
    let updated = 0
    for (const item of files) {
      if (signal?.aborted) throw new DOMException('Google Drive scan cancelled.', 'AbortError')
      const fallback = drivePathFallback(item.path)
      const named = tagsFromFilename(item.name)
      const title = item.title || (named.artist !== 'Unknown Artist' ? named.title : fallback.title)
      const artist = item.artist || (named.artist !== 'Unknown Artist' ? named.artist : fallback.artist)
      const album = fallback.album
      const existing = byGraph.get(item.id)
      if (existing) {
        existing.title = item.title || (existing.title && existing.bpm ? existing.title : title)
        existing.artist = item.artist || (existing.artist && existing.artist !== 'Unknown Artist' ? existing.artist : artist)
        existing.album = album
        existing.graphId = item.id
        existing.relPath = item.path
        existing.source = 'gdrive'
        existing.crateId = existing.crateId || 'gdrive'
        existing.blob = undefined
        if (item.duration) existing.duration = item.duration
        if (item.bpm) existing.bpm = item.bpm
        writes.push(existing)
        updated++
        continue
      }
      const track = this.blankTrack({
        id: `gg-${item.id}`,
        title,
        artist,
        album,
        source: 'gdrive',
        crateId: 'gdrive',
        graphId: item.id,
        relPath: item.path,
      })
      if (item.duration) track.duration = item.duration
      if (item.bpm) track.bpm = item.bpm
      this.tracks.push(track)
      byGraph.set(item.id, track)
      writes.push(track)
      added++
    }
    const keep = new Set(files.map((file) => file.id))
    const removed = this.tracks.filter((track) => track.source === 'gdrive' && track.graphId && !keep.has(track.graphId))
    if (removed.length) {
      const gone = new Set(removed.map((track) => track.id))
      this.tracks = this.tracks.filter((track) => !gone.has(track.id))
      await dbDeleteTracks(removed.map((track) => track.id))
    }
    await dbPutTracks(writes)
    this.tracks.sort((a, b) => a.title.localeCompare(b.title))
    this.emit()
    return { added, updated, removed: removed.length }
  }

  private blankTrack(input: {
    id: string
    title: string
    artist: string
    album: string
    source: TrackSource
    blob?: Blob
    relPath?: string
    graphId?: string
    url?: string
    crateId?: string
  }): TrackRecord {
    return {
      id: input.id,
      title: input.title,
      artist: input.artist,
      album: input.album,
      bpm: 0,
      key: '—',
      duration: 0,
      source: input.source,
      url: input.url || '',
      gridOffset: 0,
      cues: emptyCues(),
      mainCue: 0,
      crateId: input.crateId || (input.source === 'gdrive' ? 'gdrive' : 'onedrive'),
      hue: hueOf(input.title),
      blob: input.blob,
      relPath: input.relPath || '',
      graphId: input.graphId || '',
      addedAt: Date.now(),
    }
  }

  private async graphBlob(graphId: string) {
    const download = await freshDownloadUrl(graphId)
    const response = await fetch(download)
    if (!response.ok) throw new Error(`OneDrive could not stream this song (${response.status}).`)
    return response.blob()
  }

  private async fillAnalysis(ctx: AudioContext, track: TrackRecord, blob: Blob, keepBuffer = true) {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const left = audio.getChannelData(0)
    const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null
    const analysis = await analyzeTrack(left, right, audio.sampleRate)
    track.bpm = analysis.bpm
    track.key = analysis.key
    track.gridOffset = analysis.gridOffset
    track.duration = audio.duration
    if (keepBuffer) {
      this.buffers.set(track.id, audio)
      this.waves.set(track.id, buildWaveform(left, right, audio.sampleRate))
    }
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
