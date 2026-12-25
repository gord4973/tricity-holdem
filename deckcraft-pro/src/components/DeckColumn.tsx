import { useEffect, useRef, useState } from 'react'
import { formatBeats, formatLoopRange, formatTime } from '../audio/camelot'
import type { DeckId, PadMode, PitchRange, SamplerPlay, StemId } from '../audio/types'
import { JUMP_CHOICES, LOOP_CHOICES, ODD_LOOP_CHOICES, PAD_COLORS, RELEASE_PADS, ROLL_CHOICES, STEM_IDS } from '../audio/types'
import { readSettings, updateSettings } from '../lib/settings'
import { performanceMode, samplerPlay } from '../hotkeys'
import { engine } from '../studio'
import { Fader, Knob, Vu } from './controls'
import { BeatSync } from './BeatSync'
import { JogWheel } from './JogWheel'
import { YoutubeDeckChrome } from './YoutubeDeckChrome'
import type { YoutubeSong } from '../lib/youtubeCatalog'

const STEM_LABEL: Record<StemId, string> = { drums: 'Drums', bass: 'Bass', vocals: 'Vocals', inst: 'Inst' }
const RANGES: { id: PitchRange; label: string }[] = [
  { id: 8, label: '±8' },
  { id: 16, label: '±16' },
  { id: 50, label: '±50' },
  { id: 100, label: 'Wide' },
]

export function DeckColumn({
  id,
  pro,
  selected,
  onSelect,
  onCapture,
  onLoadSample,
  onClearSample,
  onRestoreSample,
  onRenameSample,
  onToggleSampleLoop,
  onOpenLibrary,
  youtubePending,
  onYoutubePendingLoad,
}: {
  id: DeckId
  pro: boolean
  selected: boolean
  onSelect: () => void
  onCapture: (index: number) => void
  onLoadSample: (index: number, file: File) => void
  onClearSample: (index: number) => void
  onRestoreSample: (index: number) => void
  onRenameSample: (index: number, name: string) => void
  onToggleSampleLoop: (index: number) => void
  onOpenLibrary: (deck: DeckId) => void
  youtubePending: YoutubeSong | null
  onYoutubePendingLoad: (song: YoutubeSong, videoId: string) => void
}) {
  const deck = engine.decks[id]
  const other: DeckId = id === 'A' ? 'B' : 'A'
  const [padMode, setPadMode] = useState<PadMode>('cues')
  const [samplerMode, setSamplerMode] = useState<SamplerPlay>('single')
  useEffect(() => {
    performanceMode[id] = padMode
    samplerPlay[id] = samplerMode
  }, [id, padMode, samplerMode])
  const [armed, setArmed] = useState<number | null>(null)
  const [captureArmed, setCaptureArmed] = useState(false)
  const [editArmed, setEditArmed] = useState(false)
  const [savedPad, setSavedPad] = useState<number | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const armedRef = useRef<number | null>(null)
  const captureArmedRef = useRef(false)
  const savedTimer = useRef(0)
  captureArmedRef.current = captureArmed

  function openPadEdit(slot: number) {
    setCaptureArmed(false)
    setEditArmed(false)
    setArmed(slot)
    setRenameDraft(engine.pads[slot]?.name || '')
  }

  function pulseSaved(slot: number) {
    window.clearTimeout(savedTimer.current)
    setSavedPad(slot)
    savedTimer.current = window.setTimeout(() => setSavedPad(null), 620)
  }

  function unity(value: number) {
    if (value < 0.03) return '−∞'
    if (Math.abs(value - 0.5) < 0.025) return '0'
    const db = value < 0.5 ? -((0.5 - value) / 0.5) * 24 : ((value - 0.5) / 0.5) * 6
    return `${db > 0 ? '+' : ''}${db.toFixed(0)}`
  }

  return (
    <section className={`deck ${selected ? 'is-selected' : ''}`} data-deck={id} onPointerDown={onSelect}>
      <header className="readout" data-help={`readout-${id.toLowerCase()}`}>
        <div className="readout-main">
          <strong>{deck.title}</strong>
          <span>
            {deck.artist}
            {deck.album ? ` · ${deck.album}` : ''}
          </span>
        </div>
        <div className="readout-nums">
          <b>{deck.effectiveBpm.toFixed(1)}</b>
          <em>BPM</em>
          <b className="key">{deck.key}</b>
          <button
            type="button"
            className={`pitch-readout ${Math.abs(deck.pitch) < 0.05 ? 'is-locked' : ''}`}
            data-testid={`pitch-readout-${id.toLowerCase()}`}
            title="Reset pitch to 0%"
            onClick={() => engine.resetPitch(id)}
          >
            {deck.pitch > 0 ? '+' : ''}{deck.pitch.toFixed(1)}%
          </button>
        </div>
        <div className="readout-sub">
          <Clock id={id} />
          {engine.masterDeck === id && deck.loaded ? (
            <button
              type="button"
              className="pill on"
              data-help="master-deck"
              data-testid={`master-${id.toLowerCase()}`}
              onClick={() => {
                engine.forceMaster(id)
                updateSettings({ masterLocked: true })
              }}
            >
              Master
            </button>
          ) : deck.loaded ? (
            <button type="button" className="pill" data-help="master-deck" onClick={() => { engine.forceMaster(id); updateSettings({ masterLocked: true }) }}>Make Master</button>
          ) : null}
          {deck.youtube ? <i className="pill on">YouTube</i> : null}
          {deck.synced ? <i className="pill on">Sync</i> : null}
          {pro ? (
            <span className="pro-toggles" data-help={`pitch-range-${id.toLowerCase()}`}>
              {RANGES.map((range) => (
                <button
                  key={range.id}
                  type="button"
                  className={deck.pitchRange === range.id ? 'on' : ''}
                  onClick={() => engine.setPitchRange(id, range.id)}
                >
                  {range.label}
                </button>
              ))}
              <button type="button" className={deck.keyLock ? 'on' : ''} data-help={`key-lock-${id.toLowerCase()}`} onClick={() => engine.toggleKeyLock(id)}>
                Key
              </button>
              <button type="button" className={deck.slip ? 'on' : ''} data-help={`slip-${id.toLowerCase()}`} onClick={() => engine.toggleSlip(id)}>
                Slip
              </button>
              <button type="button" className={deck.braking ? 'on' : ''} data-help={`brake-${id.toLowerCase()}`} onClick={() => engine.brake(id)}>
                Brake
              </button>
              <button type="button" className={deck.reverse ? 'on' : ''} data-help={`reverse-play-${id.toLowerCase()}`} data-testid={`reverse-${id.toLowerCase()}`} onClick={() => engine.toggleReverse(id)}>
                Rev
              </button>
            </span>
          ) : null}
        </div>
      </header>

      <YoutubeDeckChrome id={id} pending={youtubePending} onPendingLoad={onYoutubePendingLoad} />

      <div className={`platter side-${id.toLowerCase()}`}>
        <div className="pitch-slot"><Pitch id={id} /></div>
        <div className="jog-slot"><JogWheel id={id} onOpenLibrary={onOpenLibrary} /></div>
        <div className="transport">
          <RemainClock id={id} />
          <BeatSync id={id} />
          <div className="pair">
            <button type="button" title={id === 'A' ? 'Cue (W)' : 'Cue (O)'} data-testid={`cue-${id.toLowerCase()}`} data-help={`cue-${id.toLowerCase()}`} onClick={() => undefined} onPointerDown={() => engine.cueDown(id)} onPointerUp={() => engine.cueUp(id)} onPointerCancel={() => engine.cueUp(id)}>
              <span>Cue</span>
              <kbd className="hotkey">{id === 'A' ? 'W' : 'O'}</kbd>
            </button>
            <button type="button" title={id === 'A' ? 'Play / Pause (Q)' : 'Play / Pause (P)'} className={deck.playing ? 'play on' : 'play'} data-testid={`play-${id.toLowerCase()}`} data-help={`play-${id.toLowerCase()}`} onClick={() => engine.togglePlay(id)}>
              <span>{deck.playing ? 'Pause' : 'Play'}</span>
              <kbd className="hotkey">{id === 'A' ? 'Q' : 'P'}</kbd>
            </button>
          </div>
          <div className="pair">
            <button type="button" title={id === 'A' ? 'Tempo Sync (E)' : 'Tempo Sync (I)'} aria-label={id === 'A' ? 'Tempo Sync Deck A' : 'Tempo Sync Deck B'} className={deck.synced ? 'on' : ''} data-help={`sync-${id.toLowerCase()}`} onClick={() => engine.sync(id)}>
              <span>Sync</span>
              <kbd className="hotkey">{id === 'A' ? 'E' : 'I'}</kbd>
            </button>
            <button type="button" data-help={`tap-${id.toLowerCase()}`} onClick={() => engine.tap(id)}>
              Tap
            </button>
          </div>
          <button type="button" className="wide" data-testid={`clone-to-${other.toLowerCase()}`} data-help={`clone-${id.toLowerCase()}`} onClick={() => engine.cloneDeck(id, other, true)}>
            Clone → {other}
          </button>
        </div>
      </div>

      <div className="jumps" data-help={`jumps-${id.toLowerCase()}`}>
        {deck.loopOn ? <span className="pill on">Move</span> : null}
        {JUMP_CHOICES.map((beats) => (
          <button key={beats} type="button" onClick={() => engine.beatJump(id, beats)}>
            {beats > 0 ? `+${beats}` : beats}
          </button>
        ))}
      </div>

      <div className="loops">
        <div className="loop-sizes" data-help={`loops-${id.toLowerCase()}`}>
          {LOOP_CHOICES.map((beats) => (
            <button
              key={beats}
              type="button"
              title={beats === 4 ? (id === 'A' ? '4-beat loop (D), Shift+D exits' : '4-beat loop (J), Shift+J exits') : undefined}
              className={deck.loopOn && deck.loopBeats === beats ? 'on' : ''}
              onClick={() => engine.setAutoLoop(id, beats)}
            >
              <span>{formatBeats(beats)}</span>
              {beats === 4 ? <kbd className="hotkey">{id === 'A' ? 'D' : 'J'}</kbd> : null}
            </button>
          ))}
        </div>
        <div className="loop-actions">
          <button
            type="button"
            className={deck.loopIn != null && (deck.loopOn || deck.loopOut == null) ? 'on' : ''}
            data-testid={`loop-in-${id.toLowerCase()}`}
            data-help={`loop-in-${id.toLowerCase()}`}
            aria-pressed={deck.loopIn != null && (deck.loopOn || deck.loopOut == null)}
            onClick={(event) => {
              if (event.currentTarget.dataset.held === '1') {
                event.currentTarget.dataset.held = ''
                return
              }
              engine.loopIn(id)
            }}
            onPointerDown={(event) => holdLoop(event.currentTarget, () => engine.setLoopAdjust(id, engine.loopAdjust[id] === 'in' ? null : 'in'))}
            onPointerUp={(event) => releaseHold(event.currentTarget)}
            onPointerCancel={(event) => releaseHold(event.currentTarget)}
          >
            In
          </button>
          <button
            type="button"
            className={deck.loopOn && deck.loopOut != null ? 'on' : ''}
            data-testid={`loop-out-${id.toLowerCase()}`}
            data-help={`loop-out-${id.toLowerCase()}`}
            aria-pressed={deck.loopOn && deck.loopOut != null}
            onClick={(event) => {
              if (event.currentTarget.dataset.held === '1') {
                event.currentTarget.dataset.held = ''
                return
              }
              engine.loopOut(id)
            }}
            onPointerDown={(event) => holdLoop(event.currentTarget, () => engine.setLoopAdjust(id, engine.loopAdjust[id] === 'out' ? null : 'out'))}
            onPointerUp={(event) => releaseHold(event.currentTarget)}
            onPointerCancel={(event) => releaseHold(event.currentTarget)}
          >
            Out
          </button>
          <button type="button" data-help={`loop-resize-${id.toLowerCase()}`} title={id === 'A' ? 'Halve loop (Z)' : 'Halve loop (N)'} onClick={() => engine.loopHalve(id)}>/2</button>
          <button type="button" data-help={`loop-resize-${id.toLowerCase()}`} title={id === 'A' ? 'Double loop (X)' : 'Double loop (M)'} onClick={() => engine.loopDouble(id)}>×2</button>
          <button
            type="button"
            data-help={`reloop-${id.toLowerCase()}`}
            onClick={(event) => {
              if (event.currentTarget.dataset.held === '1') {
                event.currentTarget.dataset.held = ''
                return
              }
              if (event.shiftKey) engine.retrigger(id)
              else engine.reloop(id)
            }}
            onPointerDown={(event) => holdLoop(event.currentTarget, () => engine.retrigger(id))}
            onPointerUp={(event) => releaseHold(event.currentTarget)}
            onPointerCancel={(event) => releaseHold(event.currentTarget)}
          >
            Reloop
          </button>
          {engine.loopAdjust[id] ? <span className="pill on">Adjusting {engine.loopAdjust[id]?.toUpperCase()}</span> : null}
          <button type="button" className={deck.loopOn ? 'on' : ''} data-help={`loop-exit-${id.toLowerCase()}`} onClick={() => engine.exitLoop(id)}>Exit</button>
        </div>
        {pro ? (
          <div className="odd-loops">
            {ODD_LOOP_CHOICES.map((beats) => (
              <button key={beats} type="button" className={deck.loopOn && deck.loopBeats === beats ? 'on' : ''} onClick={() => engine.setAutoLoop(id, beats)}>
                {formatBeats(beats)}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="stems" data-help={`stems-${id.toLowerCase()}`}>
        {STEM_IDS.map((stem) => {
          const state = deck.stems[stem]
          return (
            <div key={stem} className={`stem ${state.mute ? 'is-mute' : ''} ${state.solo ? 'is-solo' : ''}`}>
              <button type="button" onClick={() => engine.toggleStemMute(id, stem)}>{STEM_LABEL[stem]}</button>
              <button type="button" className={state.solo ? 'on' : ''} onClick={() => engine.toggleStemSolo(id, stem)}>S</button>
              <Fader
                value={state.level}
                max={1.5}
                onChange={(value) => engine.setStem(id, stem, value)}
                onReset={() => engine.setStem(id, stem, 1)}
              />
            </div>
          )
        })}
      </div>

      <div className="channel">
        <Knob label="Trim" helpId={`trim-${id.toLowerCase()}`} caption={unity(deck.trim)} value={deck.trim} onChange={(value) => engine.setTrim(id, value)} onReset={() => engine.setTrim(id, 0.5)} />
        <div className="eq-knob" data-help={`eq-${id.toLowerCase()}`}>
          <Knob label="High" caption={deck.eqKill.high ? 'Kill' : unity(deck.eq.high)} value={deck.eq.high} onChange={(value) => engine.setEq(id, 'high', value)} onReset={() => engine.setEq(id, 'high', 0.5)} />
          <button type="button" className={deck.eqKill.high ? 'on' : ''} data-help={`kill-${id.toLowerCase()}`} onClick={() => engine.toggleEqKill(id, 'high')}>Kill</button>
        </div>
        <div className="eq-knob" data-help={`eq-${id.toLowerCase()}`}>
          <Knob label="Mid" caption={deck.eqKill.mid ? 'Kill' : unity(deck.eq.mid)} value={deck.eq.mid} onChange={(value) => engine.setEq(id, 'mid', value)} onReset={() => engine.setEq(id, 'mid', 0.5)} />
          <button type="button" className={deck.eqKill.mid ? 'on' : ''} data-help={`kill-${id.toLowerCase()}`} onClick={() => engine.toggleEqKill(id, 'mid')}>Kill</button>
        </div>
        <div className="eq-knob" data-help={`eq-${id.toLowerCase()}`}>
          <Knob label="Low" caption={deck.eqKill.low ? 'Kill' : unity(deck.eq.low)} value={deck.eq.low} onChange={(value) => engine.setEq(id, 'low', value)} onReset={() => engine.setEq(id, 'low', 0.5)} />
          <button type="button" className={deck.eqKill.low ? 'on' : ''} data-help={`kill-${id.toLowerCase()}`} onClick={() => engine.toggleEqKill(id, 'low')}>Kill</button>
        </div>
        <Knob
          label={engine.colorFx === 'none' || engine.colorFx === 'filter' ? 'Filter' : 'Color'}
          helpId={`filter-${id.toLowerCase()}`}
          caption={deck.filter < 0.46 ? 'Left' : deck.filter > 0.54 ? 'Right' : 'Open'}
          value={deck.filter}
          onChange={(value) => engine.setFilter(id, value)}
          onReset={() => engine.setFilter(id, 0.5)}
        />
        <Vu source={id === 'A' ? 'a' : 'b'} testId={`vu-${id.toLowerCase()}`} />
        <div className="vol">
          <Fader vertical label="Vol" helpId={`vol-${id.toLowerCase()}`} value={deck.fader} onChange={(value) => engine.setFader(id, value)} onReset={() => engine.setFader(id, 0.8)} />
          <button type="button" className={deck.cue ? 'cue on' : 'cue'} data-help={`channel-cue-${id.toLowerCase()}`} onClick={() => engine.toggleChannelCue(id)}>
            Cue
          </button>
        </div>
      </div>

      <div className="pad-bank">
        <div className="pad-modes" data-help={`pad-modes-${id.toLowerCase()}`}>
          {((pro ? ['cues', 'roll', 'sampler', 'jump', 'release'] : ['cues', 'roll', 'sampler', 'jump']) as PadMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={padMode === mode ? 'on' : ''}
              data-testid={mode === 'sampler' ? `sampler-mode-${id.toLowerCase()}` : undefined}
              data-help={mode === 'sampler' ? `sampler-play-${id.toLowerCase()}` : undefined}
              data-sampler={mode === 'sampler' && padMode === 'sampler' ? samplerMode : undefined}
              aria-pressed={padMode === mode}
              aria-label={mode === 'sampler' ? (padMode === 'sampler' ? (samplerMode === 'continuous' ? 'Sampler C' : 'Sampler S') : 'Sampler') : undefined}
              onClick={() => {
                if (mode === 'sampler') {
                  if (padMode === 'sampler') setSamplerMode((value) => (value === 'single' ? 'continuous' : 'single'))
                  else {
                    setPadMode('sampler')
                    setSamplerMode('single')
                  }
                } else {
                  setPadMode(mode)
                }
                setArmed(null)
                setCaptureArmed(false)
                setEditArmed(false)
              }}
            >
              {mode === 'cues' ? 'Hot Cue' : mode === 'roll' ? 'Loop Roll' : mode === 'jump' ? 'Jump' : mode === 'release' ? 'Release' : padMode === 'sampler' ? (
                <>
                  Sampler
                  <i className={`mode-badge ${samplerMode === 'continuous' ? 'c' : 's'}`}>{samplerMode === 'continuous' ? 'C' : 'S'}</i>
                </>
              ) : 'Sampler'}
            </button>
          ))}
        </div>
        <div className="pad-tools">
          {pro && padMode === 'cues' ? (
            <button
              type="button"
              className={engine.gateCue ? 'on' : ''}
              data-testid={`gate-cue-${id.toLowerCase()}`}
              data-help="gate-cue"
              onClick={() => {
                const next = !engine.gateCue
                engine.gateCue = next
                updateSettings({ gateCue: next })
                engine.emit()
              }}
            >
              Gate Cue
            </button>
          ) : null}
          {padMode === 'sampler' ? (
            <div className="sampler-bar">
              <button
                type="button"
                className={captureArmed ? 'on' : ''}
                data-testid={`capture-loop-${id.toLowerCase()}`}
                onClick={() => {
                  setArmed(null)
                  setEditArmed(false)
                  const next = !captureArmed
                  setCaptureArmed(next)
                  if (!next) {
                    engine.flash('Capture Loop cancelled.')
                    return
                  }
                  const region = engine.loopRegion(id)
                  if (!engine.decks[id].loaded) engine.flash(`Load a track onto Deck ${id} before capturing a loop.`)
                  else if (!region) engine.flash(`Set IN and OUT on Deck ${id}, then tap a pad to store the loop.`)
                  else engine.flash(`Tap a pad to store the Deck ${id} loop.`)
                }}
              >
                Capture Loop
              </button>
              <button
                type="button"
                className={editArmed ? 'on' : ''}
                data-testid={`edit-pad-${id.toLowerCase()}`}
                onClick={() => {
                  setArmed(null)
                  setCaptureArmed(false)
                  setEditArmed((value) => !value)
                }}
              >
                Edit
              </button>
              {captureArmed ? (
                <span className="sampler-banner" data-testid={`sampler-banner-${id.toLowerCase()}`}>
                  Tap a pad to save your IN→OUT sample
                  {engine.loopRegion(id) ? ` · ${formatLoopRange(engine.loopRegion(id)!.start, engine.loopRegion(id)!.end)}` : ''}
                </span>
              ) : editArmed ? (
                <span className="sampler-banner" data-testid={`edit-banner-${id.toLowerCase()}`}>
                  Tap a pad to edit it
                </span>
              ) : null}
            </div>
          ) : null}
          {padMode === 'sampler' && armed != null ? (
            <div className="pad-edit" data-testid={`pad-menu-${id.toLowerCase()}`}>
              <span data-testid={`pad-menu-name-${id.toLowerCase()}`}>
                Pad {armed + 1} · {engine.pads[armed]?.name || 'Empty'}
                {engine.pads[armed]?.inSec != null && engine.pads[armed]?.outSec != null
                  ? ` · ${formatLoopRange(engine.pads[armed]!.inSec!, engine.pads[armed]!.outSec!)}`
                  : ''}
              </span>
              <button type="button" onClick={() => { armedRef.current = armed; fileRef.current?.click() }}>Load file</button>
              <button
                type="button"
                className={engine.pads[armed]?.loop ? 'on' : ''}
                onClick={() => onToggleSampleLoop(armed)}
              >
                {engine.pads[armed]?.loop ? 'Loop' : 'One-Shot'}
              </button>
              {engine.pads[armed]?.inSec != null && engine.pads[armed]?.outSec != null ? (
                <span className="pad-range" data-testid={`pad-rename-range-${id.toLowerCase()}`}>
                  {formatLoopRange(engine.pads[armed]!.inSec!, engine.pads[armed]!.outSec!)}
                </span>
              ) : null}
              <input
                aria-label={`Rename pad ${armed + 1}`}
                data-testid={`pad-rename-${id.toLowerCase()}`}
                value={renameDraft}
                placeholder="Rename"
                onChange={(event) => setRenameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  onRenameSample(armed, renameDraft)
                  setRenameDraft('')
                }}
              />
              <button type="button" onClick={() => { onRenameSample(armed, renameDraft); setRenameDraft('') }}>Rename</button>
              <button type="button" onClick={() => onClearSample(armed)}>Clear</button>
              {!engine.pads[armed]?.loaded || engine.pads[armed]?.custom ? (
                <button type="button" data-testid={`restore-pad-${id.toLowerCase()}`} onClick={() => onRestoreSample(armed)}>Restore Default</button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="pad-grid" data-help={`pads-${id.toLowerCase()}`}>
          {PAD_COLORS.map((color, index) => (
            <Pad
              key={color}
              id={id}
              index={index}
              mode={padMode}
              color={color}
              samplerContinuous={samplerMode === 'continuous'}
              captureArmed={captureArmed}
              captureArmedRef={captureArmedRef}
              editArmed={editArmed}
              saved={savedPad === index}
              onArm={openPadEdit}
              onHold={(slot) => {
                setArmed(null)
                setEditArmed(false)
                if (captureArmedRef.current) {
                  setCaptureArmed(false)
                  onCapture(slot)
                  pulseSaved(slot)
                  return
                }
                if (engine.pads[slot]?.loaded) {
                  onClearSample(slot)
                  return
                }
                if (engine.loopRegion(id)) {
                  onCapture(slot)
                  pulseSaved(slot)
                  return
                }
                engine.flash(`Set IN and OUT first to store a loop on Pad ${slot + 1}`)
              }}
              onCaptureSlot={(slot) => {
                onCapture(slot)
                setCaptureArmed(false)
                pulseSaved(slot)
              }}
            />
          ))}
        </div>
        <input
          ref={fileRef}
          className="sr-only"
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac,.aiff"
          onChange={(event) => {
            const file = event.target.files?.[0]
            const slot = armedRef.current
            if (file && slot != null) onLoadSample(slot, file)
            event.target.value = ''
          }}
        />
      </div>
    </section>
  )
}

function Pitch({ id }: { id: DeckId }) {
  const deck = engine.decks[id]
  return (
    <Fader
      vertical
      label="Pitch"
      min={-deck.pitchRange}
      max={deck.pitchRange}
      value={deck.pitch}
      showCenter
      snapCenter
      lockLed
      testId={`pitch-${id.toLowerCase()}`}
      helpId={`pitch-${id.toLowerCase()}`}
      onChange={(value) => engine.setPitch(id, value)}
      onReset={() => engine.resetPitch(id)}
    />
  )
}

function holdLoop(button: HTMLButtonElement, action: () => void) {
  releaseHold(button)
  const timer = window.setTimeout(() => {
    button.dataset.held = '1'
    action()
  }, 520)
  button.dataset.hold = String(timer)
}

function releaseHold(button: HTMLButtonElement) {
  const timer = Number(button.dataset.hold || 0)
  if (timer) window.clearTimeout(timer)
  button.dataset.hold = ''
}

function padHotkey(id: DeckId, index: number) {
  const base = id === 'A' ? ['1', '2', '3', '4'] : ['7', '8', '9', '0']
  return index < 4 ? base[index] : `⇧${base[index - 4]}`
}

function RemainClock({ id }: { id: DeckId }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const deck = engine.decks[id]
      const playhead = deck.loaded ? engine.livePlayhead(id) : 0
      const remain = Math.max(0, deck.duration - playhead)
      if (labelRef.current) labelRef.current.textContent = `−${formatTime(remain)}`
      rootRef.current?.classList.toggle('is-warn', deck.loaded && remain < 30 && remain >= 15)
      rootRef.current?.classList.toggle('is-end', deck.loaded && remain < 15)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [id])
  return (
    <div
      ref={rootRef}
      className="remain-big"
      data-testid={`remain-big-${id.toLowerCase()}`}
      data-help="remaining-time"
      aria-label={`Deck ${id} remaining time`}
    >
      <span ref={labelRef}>−00:00.0</span>
    </div>
  )
}

function Clock({ id }: { id: DeckId }) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const labelRef = useRef<HTMLSpanElement>(null)
  const remainRef = useRef(readSettings().timeRemaining)
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const deck = engine.decks[id]
      const remain = Math.max(0, deck.duration - deck.playhead)
      if (labelRef.current) {
        labelRef.current.textContent = remainRef.current
          ? `−${formatTime(remain)} / ${formatTime(deck.duration)}`
          : `${formatTime(deck.playhead)} / ${formatTime(deck.duration)}`
      }
      buttonRef.current?.classList.toggle('is-warn', deck.loaded && remain < 30 && remain >= 15)
      buttonRef.current?.classList.toggle('is-end', deck.loaded && remain < 15)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [id])
  return (
    <button
      ref={buttonRef}
      type="button"
      className="clock"
      data-testid={`clock-${id.toLowerCase()}`}
      data-help="remaining-time"
      onClick={() => {
        remainRef.current = !remainRef.current
        updateSettings({ timeRemaining: remainRef.current })
      }}
    >
      <span ref={labelRef} />
    </button>
  )
}

function Pad({
  id,
  index,
  mode,
  color,
  samplerContinuous,
  captureArmed,
  captureArmedRef,
  editArmed,
  saved,
  onArm,
  onHold,
  onCaptureSlot,
}: {
  id: DeckId
  index: number
  mode: PadMode
  color: string
  samplerContinuous: boolean
  captureArmed: boolean
  captureArmedRef: { current: boolean }
  editArmed: boolean
  saved: boolean
  onArm: (index: number) => void
  onHold: (index: number) => void
  onCaptureSlot: (index: number) => void
}) {
  const deck = engine.decks[id]
  const hold = useRef(0)
  const long = useRef(false)
  const capturePress = useRef(false)
  const gestureDone = useRef(false)
  const cue = deck.cues[index]
  const pad = engine.pads[index]
  let label = String(index + 1)
  const lit = mode === 'cues' ? cue != null : mode === 'sampler' ? !!pad?.playing : false
  if (mode === 'cues') {
    label = cue == null ? 'Set' : formatTime(cue).slice(0, 5)
  } else if (mode === 'roll') {
    label = formatBeats(ROLL_CHOICES[index])
  } else if (mode === 'sampler') {
    label = pad?.loaded ? pad.name : 'Empty'
  } else if (mode === 'release') {
    label = RELEASE_PADS[index]?.label || 'FX'
  } else {
    const jump = JUMP_CHOICES[index]
    label = jump > 0 ? `+${jump}` : String(jump)
  }

  function down(event: React.PointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* A missing pointer id must not cancel the hold timer. */
    }
    long.current = false
    gestureDone.current = false
    capturePress.current = false
    if (mode === 'sampler' && event.button === 2) return
    if (mode === 'cues') {
      hold.current = window.setTimeout(() => {
        long.current = true
        engine.clearCue(id, index)
      }, 480)
      engine.onCuePad(id, index, true)
    } else if (mode === 'roll') {
      engine.loopRoll(id, ROLL_CHOICES[index], true)
    } else if (mode === 'release') {
      engine.startRelease(id, RELEASE_PADS[index].kind, event.shiftKey)
    } else if (mode === 'sampler') {
      if (captureArmedRef.current || captureArmed) {
        capturePress.current = true
        return
      }
      hold.current = window.setTimeout(() => {
        long.current = true
        onHold(index)
      }, 450)
    }
  }

  function up(event?: React.PointerEvent<HTMLButtonElement>) {
    window.clearTimeout(hold.current)
    if (gestureDone.current) return
    gestureDone.current = true
    if (mode === 'cues') {
      engine.onCuePad(id, index, false)
      return
    }
    if (mode === 'roll') {
      engine.loopRoll(id, ROLL_CHOICES[index], false)
      return
    }
    if (mode === 'release') {
      if (!event?.shiftKey) engine.stopRelease(id)
      return
    }
    if (mode === 'sampler') {
      if (event?.button === 2) return
      if (capturePress.current || captureArmedRef.current || captureArmed) {
        capturePress.current = false
        onCaptureSlot(index)
        return
      }
      if (long.current) return
      if (editArmed) {
        onArm(index)
        return
      }
      engine.triggerPad(index, samplerContinuous)
      return
    }
    engine.beatJump(id, JUMP_CHOICES[index])
  }

  return (
    <button
      type="button"
      title={`${padHotkey(id, index)} · pad ${index + 1}`}
      className={`pad touch ${lit ? 'lit' : ''} ${mode === 'sampler' && !pad?.loaded ? 'is-empty' : ''} ${captureArmed ? 'is-capture' : ''} ${editArmed ? 'is-edit' : ''} ${saved ? 'is-saved' : ''}`}
      data-empty={mode === 'sampler' && !pad?.loaded ? '1' : '0'}
      data-testid={`pad-${id.toLowerCase()}-${index + 1}`}
      data-playing={mode === 'sampler' && pad?.playing ? '1' : '0'}
      data-looping={mode === 'sampler' && pad?.playing && pad.looping ? '1' : '0'}
      style={{ '--pad': color } as React.CSSProperties}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(event) => {
        event.preventDefault()
        if (mode !== 'sampler' || long.current) return
        onArm(index)
      }}
    >
      <small>{index + 1}</small>
      <b>{label}</b>
      {mode === 'sampler' && pad?.loaded && pad.inSec != null && pad.outSec != null ? (
        <em className="pad-range" data-testid={`pad-range-${id.toLowerCase()}-${index + 1}`}>{formatLoopRange(pad.inSec, pad.outSec)}</em>
      ) : mode === 'sampler' && !pad?.loaded ? (
        <em className="pad-range">Hold to save</em>
      ) : null}
      <kbd className="hotkey">{padHotkey(id, index)}</kbd>
    </button>
  )
}
