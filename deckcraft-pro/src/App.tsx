import { useEffect, useRef, useState } from 'react'
import type { DeckId } from './audio/types'
import { emptyCues } from './audio/types'
import { recordingName } from './audio/engine'
import { audioBufferToWav } from './audio/wav'
import { CenterMixer } from './components/CenterMixer'
import { DeckColumn } from './components/DeckColumn'
import { LibraryDrawer } from './components/LibraryDrawer'
import { PowerGate, QuickStart } from './components/Overlays'
import { RecorderDrawer } from './components/RecorderDrawer'
import { RoutingModal } from './components/RoutingModal'
import { bindHotkeys } from './hotkeys'
import { useEngineRevision } from './hooks'
import type { TrackRecord } from './lib/db'
import { catalog, engine } from './studio'

type Skill = 'guided' | 'pro'
type Panel = 'library' | 'routing' | 'recorder' | null

export function App() {
  useEngineRevision()
  const [skill, setSkill] = useState<Skill>(() => (localStorage.getItem('deckcraft-skill') === 'pro' ? 'pro' : 'guided'))
  const [ready, setReady] = useState(false)
  const [booting, setBooting] = useState(false)
  const [progress, setProgress] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  const [quick, setQuick] = useState(false)
  const [guideTab, setGuideTab] = useState<'start' | 'keys'>('start')
  const [hotkeysOn, setHotkeysOn] = useState(() => localStorage.getItem('deckcraft-hotkeys') !== 'off')
  const [selected, setSelected] = useState<DeckId>('A')
  const hotkeysRef = useRef(hotkeysOn)
  hotkeysRef.current = hotkeysOn
  const [quantize, setQuantize] = useState(true)

  useEffect(() => {
    void catalog.load().catch(() => engine.flash('This browser blocked local storage for the library.'))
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
    return bindHotkeys({
      hotkeysOn: () => hotkeysRef.current,
      powered: () => engine.powered,
      toggleLibrary: () => setPanel((current) => (current === 'library' ? null : 'library')),
      toggleGuide: () => {
        setQuick((open) => {
          if (open) return false
          setGuideTab('keys')
          return true
        })
      },
      closeOverlays: () => {
        setPanel(null)
        setQuick(false)
      },
      toggleRecord: () => {
        if (engine.recording.active) void engine.stopRecording()
        else {
          engine.startRecording('wav')
          setPanel('recorder')
        }
      },
    })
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
        try {
          const audio = await engine.ctx.decodeAudioData(await sample.blob.slice(0).arrayBuffer())
          engine.loadPad(sample.slot, audio, sample.name, sample.bpm, sample.loop, true)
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
          <button type="button" className={skill === 'guided' ? 'on' : ''} data-testid="mode-guided" onClick={() => { setSkill('guided'); localStorage.setItem('deckcraft-skill', 'guided') }}>
            Guided
          </button>
          <button type="button" className={skill === 'pro' ? 'on' : ''} data-testid="mode-pro" onClick={() => { setSkill('pro'); localStorage.setItem('deckcraft-skill', 'pro') }}>
            Pro
          </button>
        </div>
        <p className="status-line" data-testid="status">{engine.status || (ready ? 'Console live. Scratch, sync, and blend.' : 'Tap Power to start audio.')}</p>
        <div className="top-actions">
          <button type="button" className={quantize ? 'on' : ''} onClick={() => { const next = !quantize; setQuantize(next); engine.quantize = next }}>
            Quantize
          </button>
          <button type="button" className={hotkeysOn ? 'on' : ''} data-testid="hotkeys" title="Keyboard hotkeys" onClick={toggleHotkeys}>
            Keys
          </button>
          <button type="button" title="Library (F)" data-testid="library" onClick={() => setPanel('library')}>
            <span>Library</span>
            <kbd className="hotkey">F</kbd>
          </button>
          <button type="button" data-testid="routing" onClick={() => setPanel('routing')}>Routing</button>
          <button type="button" title="Record (R)" data-testid="record" onClick={() => setPanel('recorder')}>
            <span>Record</span>
            <kbd className="hotkey">R</kbd>
          </button>
          <button type="button" title="Guide (?)" data-testid="guide" onClick={() => { setGuideTab('start'); setQuick(true) }}>
            <span>Guide</span>
            <kbd className="hotkey">?</kbd>
          </button>
        </div>
      </header>

      <main className="console">
        <DeckColumn
          id="A"
          pro={skill === 'pro'}
          selected={selected === 'A'}
          onSelect={() => setSelected('A')}
          onCapture={(index) => capturePad('A', index)}
          onLoadSample={(index, file) => void loadSample(index, file)}
          onClearSample={(index) => clearSample(index)}
        />
        <CenterMixer guided={skill === 'guided'} />
        <DeckColumn
          id="B"
          pro={skill === 'pro'}
          selected={selected === 'B'}
          onSelect={() => setSelected('B')}
          onCapture={(index) => capturePad('B', index)}
          onLoadSample={(index, file) => void loadSample(index, file)}
          onClearSample={(index) => clearSample(index)}
        />
      </main>

      <LibraryDrawer open={panel === 'library'} selected={selected} onClose={() => setPanel(null)} onLoad={(track, deck) => void loadTrack(track, deck)} />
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
      {!ready ? <PowerGate booting={booting} progress={progress} onPower={() => void power()} /> : null}
      <span className="sr-only" data-testid="boot-state">{ready ? 'ready' : 'off'}</span>
    </div>
  )
}

function capturePad(deck: DeckId, index: number) {
  const result = engine.capturePad(deck, index)
  if (!result) return
  void catalog.saveSample({
    slot: index,
    name: result.name,
    blob: audioBufferToWav(result.buffer),
    bpm: result.bpm,
    loop: true,
  })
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
  void catalog.deleteSample(index)
}
