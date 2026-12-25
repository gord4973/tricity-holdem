import { useEffect, useRef, useState } from 'react'
import type { DeckId } from './audio/types'
import { recordingName } from './audio/engine'
import { audioBufferToWav } from './audio/wav'
import { CenterMixer } from './components/CenterMixer'
import { DeckColumn } from './components/DeckColumn'
import { HelpMode } from './components/HelpMode'
import { LibraryDrawer } from './components/LibraryDrawer'
import { OperatorGuide } from './components/OperatorGuide'
import { OwnerManual } from './components/OwnerManual'
import { PowerGate, QuickStart } from './components/Overlays'
import { RecorderDrawer } from './components/RecorderDrawer'
import { RoutingModal } from './components/RoutingModal'
import { bindHotkeys } from './hotkeys'
import { useEngineRevision } from './hooks'
import type { TrackRecord } from './lib/db'
import { dbGetYoutubeLink } from './lib/db'
import { MANUAL_SECTIONS } from './data/manualPages'
import { completeGraphRedirect } from './lib/onedrive'
import { restoreGdriveSettings } from './lib/gdrive'
import { catalog, engine } from './studio'
import type { PlaylistTrack } from './lib/playlists'
import { loadYoutubeCatalog, type YoutubeSong } from './lib/youtubeCatalog'
import { resolveYoutubeVideoId } from './lib/youtubeIds'
import { SettingsSheet } from './components/SettingsSheet'
import { YoutubeSamplerHost } from './components/YoutubeSamplerHost'
import { emptyCues } from './audio/types'

type Skill = 'guided' | 'pro'
type Panel = 'library' | 'routing' | 'recorder' | 'settings' | null
type LibraryTab = 'library' | 'onedrive' | 'gdrive' | 'youtube' | 'playlists'

export function App() {
  useEngineRevision()
  const [skill, setSkill] = useState<Skill>(() => (localStorage.getItem('deckcraft-skill') === 'pro' ? 'pro' : 'guided'))
  const [ready, setReady] = useState(false)
  const [booting, setBooting] = useState(false)
  const [progress, setProgress] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  const [manualOpen, setManualOpen] = useState(() => wantsManual())
  const [helpOn, setHelpOn] = useState(false)
  const helpRef = useRef(false)
  helpRef.current = helpOn
  const [quick, setQuick] = useState(false)
  const [guideTab, setGuideTab] = useState<'start' | 'keys'>('start')
  const [hotkeysOn, setHotkeysOn] = useState(() => localStorage.getItem('deckcraft-hotkeys') !== 'off')
  const [selected, setSelected] = useState<DeckId>('A')
  const [libraryTarget, setLibraryTarget] = useState<DeckId | null>(null)
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('onedrive')
  const [youtubePending, setYoutubePending] = useState<Record<DeckId, YoutubeSong | null>>({ A: null, B: null })
  const hotkeysRef = useRef(hotkeysOn)
  hotkeysRef.current = hotkeysOn
  const [quantize, setQuantize] = useState(true)

  useEffect(() => {
    void catalog.load()
      .catch(() => engine.flash('This browser blocked local storage for the library.'))
      .then(() => restoreGdriveSettings())
      .then(() => catalog.bootstrapHostDrive())
      .catch(() => undefined)
    void completeGraphRedirect()
      .then((message) => {
        if (!message) return
        engine.flash(message)
        setPanel('library')
      })
      .catch((error: unknown) => engine.flash(error instanceof Error ? error.message : 'OneDrive sign-in failed.'))
    engine.onCueChange = (deck, trackId, cues, mainCue) => {
      void catalog.updateCues(trackId, cues, mainCue)
      const other: DeckId = deck === 'A' ? 'B' : 'A'
      if (engine.decks[other].trackId === trackId) {
        engine.decks[other].cues = cues.map((cue) => cue)
        engine.decks[other].mainCue = mainCue
        engine.emit()
      }
    }
    engine.onRecordingReady = (blob, mime, duration) => {
      void catalog.saveRecording(recordingName(mime), blob, duration)
      engine.flash('Mix saved in the recordings vault.')
    }
    return () => {
      engine.onCueChange = null
      engine.onRecordingReady = null
    }
  }, [])

  useEffect(() => {
    const syncManual = () => setManualOpen(wantsManual())
    window.addEventListener('hashchange', syncManual)
    window.addEventListener('popstate', syncManual)
    const stopHotkeys = bindHotkeys({
      hotkeysOn: () => hotkeysRef.current,
      powered: () => engine.powered,
      toggleLibrary: () => setPanel((current) => {
        if (current === 'library') {
          setLibraryTarget(null)
          return null
        }
        setLibraryTarget(null)
        return 'library'
      }),
      toggleGuide: () => {
        setQuick((open) => {
          if (open) return false
          setGuideTab('keys')
          return true
        })
      },
      closeOverlays: () => {
        if (helpRef.current) {
          setHelpOn(false)
          return
        }
        setPanel(null)
        setLibraryTarget(null)
        setQuick(false)
        closeManual()
      },
      toggleRecord: () => {
        if (engine.recording.active) void engine.stopRecording()
        else {
          engine.startRecording('wav')
          setPanel('recorder')
        }
      },
    })
    return () => {
      stopHotkeys()
      window.removeEventListener('hashchange', syncManual)
      window.removeEventListener('popstate', syncManual)
    }
  }, [])

  function toggleHotkeys() {
    setHotkeysOn((on) => {
      const next = !on
      localStorage.setItem('deckcraft-hotkeys', next ? 'on' : 'off')
      return next
    })
  }

  async function power() {
    setBooting(true)
    setProgress('Waking the audio engine…')
    try {
      await engine.unlock()
      const saved = localStorage.getItem('deckcraft-output')
      if (saved === 'standard' || saved === 'split' || saved === 'multi') engine.setOutputMode(saved)
      await catalog.ensureDemos(engine.ctx!, (label, ratio) => setProgress(`${label} · ${Math.round(ratio * 100)}%`))
      const samples = await catalog.savedSamples()
      for (const sample of samples) {
        if (!engine.ctx) break
        if (sample.cleared) {
          engine.emptyPad(sample.slot)
          continue
        }
        const youtube = sample.youtube || await readYoutubeSample(sample.blob)
        if (youtube?.videoId) {
          engine.loadYoutubePad(sample.slot, youtube.videoId, sample.name, sample.bpm, sample.loop, youtube.inSec, youtube.outSec)
          continue
        }
        try {
          const audio = await engine.ctx.decodeAudioData(await sample.blob.slice(0).arrayBuffer())
          engine.loadPad(sample.slot, audio, sample.name, sample.bpm, sample.loop, true, sample.inSec ?? null, sample.outSec ?? null)
        } catch {
          /* skip a sample this browser cannot decode */
        }
      }
      setReady(true)
      setProgress('')
      if (skill === 'guided' && !localStorage.getItem('deckcraft-quickstart')) setQuick(true)
    } catch (error) {
      engine.flash(error instanceof Error ? error.message : 'Audio could not start. Tap Power again.')
      setProgress('')
    } finally {
      setBooting(false)
    }
  }

  async function loadTrack(track: TrackRecord, deck: DeckId) {
    if (!engine.ctx) {
      engine.flash('Power on the console before loading tracks.')
      return
    }
    if (!engine.allowLoad(deck)) return
    try {
      engine.flash(`Loading ${track.title}…`)
      const buffer = await catalog.materialize(engine.ctx, track)
      engine.loadToDeck(deck, buffer, {
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        bpm: track.bpm || 120,
        key: track.key || '—',
        gridOffset: track.gridOffset || 0,
        hue: track.hue,
        cues: track.cues?.length === 8 ? track.cues : emptyCues(),
        mainCue: track.mainCue || 0,
        waveform: catalog.waveFor(track.id),
      })
      setSelected(deck)
      engine.flash(`${track.title} is on Deck ${deck}.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load that track.'
      engine.flash(`${message} If this is a cloud link, the host may be blocking the browser. Use Open link or import the file from Files.`)
    }
  }

  function openLibraryForDeck(deck: DeckId) {
    if (engine.decks[deck].loaded) return
    setSelected(deck)
    setLibraryTarget(deck)
    setLibraryTab('library')
    setPanel('library')
  }

  async function loadYoutubeSong(song: YoutubeSong, deck: DeckId, videoId = '') {
    if (!engine.ctx) {
      engine.flash('Power on the console before loading tracks.')
      return
    }
    if (!engine.allowLoad(deck)) return
    try {
      engine.flash(`Loading ${song.title}…`)
      const linked = await dbGetYoutubeLink(song.id)
      if (linked) {
        const buffer = await engine.ctx.decodeAudioData(await linked.blob.arrayBuffer())
        engine.loadToDeck(deck, buffer, {
          trackId: `yt-${song.id}`,
          title: song.title,
          artist: song.artist,
          album: song.genre || 'YouTube Songs',
          bpm: song.bpm || 120,
          key: song.key || '—',
          gridOffset: 0,
          hue: 28,
          cues: emptyCues(),
          mainCue: 0,
          waveform: null,
        })
        setYoutubePending((current) => ({ ...current, [deck]: null }))
        setSelected(deck)
        engine.flash(`${song.title} is on Deck ${deck} from the linked file.`)
        return
      }
      const resolved = videoId || await resolveYoutubeVideoId(song.id, song.youtubeQuery)
      if (!resolved) {
        setYoutubePending((current) => ({ ...current, [deck]: song }))
        setSelected(deck)
        setPanel(null)
        engine.flash(`Paste a YouTube URL for ${song.title} on Deck ${deck}.`)
        return
      }
      engine.loadYoutubeDeck(deck, {
        trackId: `yt-${song.id}`,
        title: song.title,
        artist: song.artist,
        album: 'YouTube Stream',
        bpm: song.bpm || 120,
        key: song.key || '—',
        gridOffset: 0,
        hue: 28,
        cues: emptyCues(),
        mainCue: 0,
        waveform: null,
        videoId: resolved,
        youtubeSongId: song.id,
        duration: song.durationSec || 0,
      })
      setYoutubePending((current) => ({ ...current, [deck]: null }))
      setSelected(deck)
      engine.flash(`${song.title} is on Deck ${deck} as a YouTube Stream.`)
    } catch (error) {
      engine.flash(error instanceof Error ? error.message : 'Could not load that YouTube song.')
    }
  }

  async function loadPlaylistTrack(track: PlaylistTrack, deck: DeckId) {
    if (track.kind === 'track') {
      const found = catalog.tracks.find((item) => item.id === track.refId)
      if (!found) {
        engine.flash('That playlist song is not in this library.')
        return
      }
      await loadTrack(found, deck)
      return
    }
    const songs = await loadYoutubeCatalog()
    const song = songs.find((item) => item.id === track.refId)
    if (!song) {
      engine.flash('That YouTube song is not in the catalog.')
      return
    }
    await loadYoutubeSong(song, deck)
  }

  async function onFiles(files: File[]) {
    if (!engine.ctx || !files.length) return
    try {
      await catalog.importFiles(engine.ctx, files, (label) => engine.flash(label))
      setPanel('library')
    } catch (error) {
      engine.flash(error instanceof Error ? error.message : 'Import failed.')
    }
  }

  return (
    <>
    <div
      className="app"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        void onFiles([...event.dataTransfer.files])
      }}
    >
      <header className="topbar">
        <a className="club-back" href="/host/club">← TriCity Club</a>
        <div className="brand">
          <span className="mark" aria-hidden />
          <div>
            <h1>DeckCraft Pro</h1>
            <small>{ready ? (engine.usingWorklet ? 'Low-latency engine' : 'Compatible engine') : 'Club console'}</small>
          </div>
        </div>
        <div className="mode-switch" role="group" aria-label="Skill mode">
          <button type="button" className={skill === 'guided' ? 'on' : ''} data-testid="mode-guided" data-help="guided-mode" onClick={() => { setSkill('guided'); localStorage.setItem('deckcraft-skill', 'guided') }}>
            Guided
          </button>
          <button type="button" className={skill === 'pro' ? 'on' : ''} data-testid="mode-pro" data-help="pro-mode" onClick={() => { setSkill('pro'); localStorage.setItem('deckcraft-skill', 'pro') }}>
            Pro
          </button>
        </div>
        <p className="status-line" data-testid="status">{engine.status || (ready ? 'Console live. Scratch, sync, and blend.' : 'Tap Power to start audio.')}</p>
        <div className="top-actions">
          <button type="button" className={quantize ? 'on' : ''} data-help="quantize" onClick={() => { const next = !quantize; setQuantize(next); engine.quantize = next }}>
            Quantize
          </button>
          <button type="button" className={hotkeysOn ? 'on' : ''} data-testid="hotkeys" data-help="keys-toggle" title="Keyboard hotkeys" onClick={toggleHotkeys}>
            Keys
          </button>
          <button type="button" title="Library (F)" data-testid="library" data-help="library" onClick={() => { setLibraryTarget(null); setLibraryTab('onedrive'); setPanel('library') }}>
            <span>Library</span>
            <kbd className="hotkey">F</kbd>
          </button>
          <button type="button" title="YouTube Songs" data-testid="youtube-songs" data-help="youtube-songs" onClick={() => { setLibraryTarget(null); setLibraryTab('youtube'); setPanel('library') }}>
            <span>YouTube Songs</span>
          </button>
          <button
            type="button"
            className={engine.dualYoutubePlay ? 'on' : ''}
            data-testid="dual-youtube"
            data-help="dual-youtube"
            aria-pressed={engine.dualYoutubePlay}
            title="Dual YouTube Play"
            onClick={() => engine.setDualYoutubePlay(!engine.dualYoutubePlay)}
          >
            Dual YT {engine.dualYoutubePlay ? 'On' : 'Off'}
          </button>
          <button type="button" data-testid="settings" data-help="settings" onClick={() => setPanel('settings')}>Settings</button>
          <button type="button" data-testid="routing" data-help="routing" onClick={() => setPanel('routing')}>Routing</button>
          <button type="button" title="Record (R)" data-testid="record" data-help="record" onClick={() => setPanel('recorder')}>
            <span>Record</span>
            <kbd className="hotkey">R</kbd>
          </button>
          <button
            type="button"
            className={helpOn ? 'on help-on' : ''}
            data-testid="help-toggle"
            data-help-ui="toggle"
            title="Help mode"
            onClick={() => setHelpOn((value) => !value)}
          >
            ? Help
          </button>
          <button type="button" title="Guide (?)" data-testid="guide" data-help="guide" onClick={() => { setGuideTab('start'); setQuick(true) }}>
            <span>Guide</span>
            <kbd className="hotkey">?</kbd>
          </button>
          <button type="button" title="Owner's manual" data-testid="manual" data-help="manual" onClick={() => openManual()}>
            <span>Manual</span>
          </button>
        </div>
      </header>

      <main className="console">
        <DeckColumn
          id="A"
          pro={skill === 'pro'}
          selected={selected === 'A'}
          onSelect={() => setSelected('A')}
          onCapture={(index) => void capturePad('A', index)}
          onLoadSample={(index, file) => void loadSample(index, file)}
          onClearSample={(index) => clearSample(index)}
          onRestoreSample={(index) => restoreSample(index)}
          onRenameSample={(index, name) => void renameSample(index, name)}
          onToggleSampleLoop={(index) => void toggleSampleLoop(index)}
          onOpenLibrary={openLibraryForDeck}
          youtubePending={youtubePending.A}
          onYoutubePendingLoad={(song, videoId) => void loadYoutubeSong(song, 'A', videoId)}
        />
        <CenterMixer guided={skill === 'guided'} onOpenLibrary={openLibraryForDeck} />
        <DeckColumn
          id="B"
          pro={skill === 'pro'}
          selected={selected === 'B'}
          onSelect={() => setSelected('B')}
          onCapture={(index) => void capturePad('B', index)}
          onLoadSample={(index, file) => void loadSample(index, file)}
          onClearSample={(index) => clearSample(index)}
          onRestoreSample={(index) => restoreSample(index)}
          onRenameSample={(index, name) => void renameSample(index, name)}
          onToggleSampleLoop={(index) => void toggleSampleLoop(index)}
          onOpenLibrary={openLibraryForDeck}
          youtubePending={youtubePending.B}
          onYoutubePendingLoad={(song, videoId) => void loadYoutubeSong(song, 'B', videoId)}
        />
      </main>

      <LibraryDrawer
        open={panel === 'library'}
        selected={selected}
        loadTarget={libraryTarget}
        onClose={() => {
          setPanel(null)
          setLibraryTarget(null)
        }}
        startTab={libraryTab}
        onLoad={(track, deck) => void loadTrack(track, deck)}
        onLoadYoutube={(song, deck) => void loadYoutubeSong(song, deck)}
        onLoadPlaylistTrack={(track, deck) => void loadPlaylistTrack(track, deck)}
      />
      <SettingsSheet open={panel === 'settings'} onClose={() => setPanel(null)} />
      <RoutingModal open={panel === 'routing'} onClose={() => setPanel(null)} />
      <RecorderDrawer open={panel === 'recorder'} onClose={() => setPanel(null)} />
      {quick ? (
        <QuickStart
          tab={guideTab}
          onTab={setGuideTab}
          hotkeysOn={hotkeysOn}
          onToggleHotkeys={toggleHotkeys}
          onClose={() => setQuick(false)}
          onStarter={() => {
            const midnight = catalog.tracks.find((track) => track.id === 'midnight-pulse')
            const neon = catalog.tracks.find((track) => track.id === 'neon-warehouse')
            if (midnight) void loadTrack(midnight, 'A')
            if (neon) void loadTrack(neon, 'B')
            localStorage.setItem('deckcraft-quickstart', '1')
            setQuick(false)
          }}
        />
      ) : null}
      <HelpMode
        on={helpOn && !manualOpen}
        onReadManual={(sectionId) => {
          setHelpOn(false)
          openManual(sectionId)
        }}
      />
      <OwnerManual open={manualOpen} onClose={() => closeManual()} />
      <YoutubeSamplerHost />
      {engine.status ? <div className="status-toast" data-testid="status-toast">{engine.status}</div> : null}
      {!ready && !manualOpen ? <PowerGate booting={booting} progress={progress} onPower={() => void power()} /> : null}
      <span className="sr-only" data-testid="boot-state">{ready ? 'ready' : 'off'}</span>
    </div>
    {manualOpen ? <OperatorGuide /> : null}
    </>
  )
}

const MANUAL_HASHES = new Set(['manual', 'diagrams', ...MANUAL_SECTIONS.map((section) => section.id)])

function wantsManual() {
  const params = new URLSearchParams(window.location.search)
  const hash = window.location.hash.replace(/^#/, '')
  return params.get('view') === 'manual' || MANUAL_HASHES.has(hash)
}

function openManual(sectionId = 'manual') {
  const url = new URL(window.location.href)
  url.searchParams.set('view', 'manual')
  url.hash = sectionId
  window.history.replaceState({}, '', url)
  window.dispatchEvent(new Event('hashchange'))
}

function closeManual() {
  const url = new URL(window.location.href)
  url.searchParams.delete('view')
  url.hash = ''
  window.history.replaceState({}, '', url.pathname + url.search)
  window.dispatchEvent(new Event('hashchange'))
}

async function capturePad(deck: DeckId, index: number) {
  const result = engine.capturePad(deck, index)
  if (!result) return
  try {
    if (result.youtube) {
      await catalog.saveSample({
        slot: index,
        name: result.name,
        blob: new Blob([JSON.stringify({
          kind: 'deckcraft-youtube-loop',
          videoId: result.videoId,
          inSec: result.inSec,
          outSec: result.outSec,
        })], { type: 'application/json' }),
        bpm: result.bpm,
        loop: result.loop,
        inSec: result.inSec,
        outSec: result.outSec,
        youtube: { videoId: result.videoId, inSec: result.inSec, outSec: result.outSec },
      })
      return
    }
    if (!result.buffer) {
      engine.flash(`Pad ${index + 1} could not store that loop because the deck audio is missing.`)
      return
    }
    await catalog.saveSample({
      slot: index,
      name: result.name,
      blob: audioBufferToWav(result.buffer),
      bpm: result.bpm,
      loop: result.loop,
      inSec: result.inSec,
      outSec: result.outSec,
    })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'the browser blocked the save'
    engine.flash(`Pad ${index + 1} has the loop, but it could not be kept after reload: ${reason}`)
  }
}

async function readYoutubeSample(blob: Blob) {
  if (!blob || blob.size < 8 || blob.size > 4000) return null
  if (blob.type && blob.type !== 'application/json' && blob.type !== 'text/plain') return null
  try {
    const parsed = JSON.parse(await blob.text()) as { kind?: string; videoId?: string; inSec?: number; outSec?: number }
    if (parsed.kind !== 'deckcraft-youtube-loop' || !parsed.videoId) return null
    if (typeof parsed.inSec !== 'number' || typeof parsed.outSec !== 'number') return null
    return { videoId: parsed.videoId, inSec: parsed.inSec, outSec: parsed.outSec }
  } catch {
    return null
  }
}

async function updateSavedSample(index: number, patch: { name?: string; loop?: boolean }) {
  const samples = await catalog.savedSamples()
  const current = samples.find((sample) => sample.slot === index)
  if (!current) return
  await catalog.saveSample({ ...current, ...patch })
}

async function renameSample(index: number, name: string) {
  const next = name.trim()
  if (!next) return
  engine.renamePad(index, next)
  await updateSavedSample(index, { name: next })
  engine.flash(`Pad ${index + 1} renamed to ${next}.`)
}

async function toggleSampleLoop(index: number) {
  const pad = engine.pads[index]
  if (!pad?.loaded) return
  const loop = !pad.loop
  engine.setPadLoop(index, loop)
  await updateSavedSample(index, { loop })
  engine.flash(loop ? `Pad ${index + 1} loops until you tap it again.` : `Pad ${index + 1} plays once.`)
}

async function loadSample(index: number, file: File) {
  if (!engine.ctx) return
  try {
    const audio = await engine.ctx.decodeAudioData(await file.arrayBuffer())
    engine.loadPad(index, audio, file.name.replace(/\.[^.]+$/, ''), 0, false, true)
    void catalog.saveSample({ slot: index, name: file.name.replace(/\.[^.]+$/, ''), blob: file, bpm: 0, loop: false })
    engine.flash(`${file.name} is on sampler pad ${index + 1}.`)
  } catch {
    engine.flash('That file could not be decoded.')
  }
}

function clearSample(index: number) {
  engine.clearPad(index)
  void catalog.saveSample({
    slot: index,
    name: 'Empty',
    blob: new Blob(),
    bpm: 0,
    loop: false,
    cleared: true,
  })
}

function restoreSample(index: number) {
  engine.restorePad(index)
  void catalog.deleteSample(index)
}
