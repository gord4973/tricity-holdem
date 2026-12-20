import { useEffect, useRef, useState } from 'react'
import { formatBeats, formatTime } from '../audio/camelot'
import type { DeckId, PadMode, PitchRange, StemId } from '../audio/types'
import { JUMP_CHOICES, LOOP_CHOICES, PAD_COLORS, ROLL_CHOICES, STEM_IDS } from '../audio/types'
import { performanceMode } from '../hotkeys'
import { engine } from '../studio'
import { Fader, Knob, Vu } from './controls'
import { JogWheel } from './JogWheel'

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
}: {
  id: DeckId
  pro: boolean
  selected: boolean
  onSelect: () => void
  onCapture: (index: number) => void
  onLoadSample: (index: number, file: File) => void
  onClearSample: (index: number) => void
}) {
  const deck = engine.decks[id]
  const other: DeckId = id === 'A' ? 'B' : 'A'
  const [padMode, setPadMode] = useState<PadMode>('cues')
  useEffect(() => {
    performanceMode[id] = padMode
  }, [id, padMode])
  const [armed, setArmed] = useState<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const armedRef = useRef<number | null>(null)

  function unity(value: number) {
    if (value < 0.03) return '−∞'
    if (Math.abs(value - 0.5) < 0.025) return '0'
    const db = value < 0.5 ? -((0.5 - value) / 0.5) * 24 : ((value - 0.5) / 0.5) * 6
    return `${db > 0 ? '+' : ''}${db.toFixed(0)}`
  }

  return (
    <section className={`deck ${selected ? 'is-selected' : ''}`} data-deck={id} onPointerDown={onSelect}>
      <header className="readout">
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
          <em>{deck.pitch > 0 ? '+' : ''}{deck.pitch.toFixed(1)}%</em>
        </div>
        <div className="readout-sub">
          <Clock id={id} />
          {engine.masterDeck === id && deck.loaded ? <i className="pill">Master</i> : null}
          {deck.synced ? <i className="pill on">Sync</i> : null}
          {pro ? (
            <span className="pro-toggles">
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
              <button type="button" className={deck.keyLock ? 'on' : ''} onClick={() => engine.toggleKeyLock(id)}>
                Key
              </button>
              <button type="button" className={deck.slip ? 'on' : ''} onClick={() => engine.toggleSlip(id)}>
                Slip
              </button>
              <button type="button" className={deck.braking ? 'on' : ''} onClick={() => engine.brake(id)}>
                Brake
              </button>
            </span>
          ) : null}
        </div>
      </header>

      <div className={`platter side-${id.toLowerCase()}`}>
        <div className="pitch-slot"><Pitch id={id} /></div>
        <div className="jog-slot"><JogWheel id={id} /></div>
        <div className="transport">
          <div className="pair">
            <button type="button" title={id === 'A' ? 'Cue (W)' : 'Cue (O)'} data-testid={`cue-${id.toLowerCase()}`} onClick={() => undefined} onPointerDown={() => engine.cueDown(id)} onPointerUp={() => engine.cueUp(id)} onPointerCancel={() => engine.cueUp(id)}>
              <span>Cue</span>
              <kbd className="hotkey">{id === 'A' ? 'W' : 'O'}</kbd>
            </button>
            <button type="button" title={id === 'A' ? 'Play / Pause (Q)' : 'Play / Pause (P)'} className={deck.playing ? 'play on' : 'play'} data-testid={`play-${id.toLowerCase()}`} onClick={() => engine.togglePlay(id)}>
              <span>{deck.playing ? 'Pause' : 'Play'}</span>
              <kbd className="hotkey">{id === 'A' ? 'Q' : 'P'}</kbd>
            </button>
          </div>
          <div className="pair">
            <button type="button" title={id === 'A' ? 'Sync (E)' : 'Sync (I)'} className={deck.synced ? 'on' : ''} onClick={() => engine.sync(id)}>
              <span>Sync</span>
              <kbd className="hotkey">{id === 'A' ? 'E' : 'I'}</kbd>
            </button>
            <button type="button" onClick={() => engine.tap(id)}>
              Tap
            </button>
          </div>
          <button type="button" className="wide" data-testid={`clone-to-${other.toLowerCase()}`} onClick={() => engine.cloneDeck(id, other, true)}>
            Clone → {other}
          </button>
        </div>
      </div>

      <div className="jumps">
        {JUMP_CHOICES.map((beats) => (
          <button key={beats} type="button" onClick={() => engine.beatJump(id, beats)}>
            {beats > 0 ? `+${beats}` : beats}
          </button>
        ))}
      </div>

      <div className="loops">
        <div className="loop-sizes">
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
          <button type="button" onClick={() => engine.loopIn(id)}>In</button>
          <button type="button" onClick={() => engine.loopOut(id)}>Out</button>
          <button type="button" title={id === 'A' ? 'Halve loop (Z)' : 'Halve loop (N)'} onClick={() => engine.loopHalve(id)}>/2</button>
          <button type="button" title={id === 'A' ? 'Double loop (X)' : 'Double loop (M)'} onClick={() => engine.loopDouble(id)}>×2</button>
          <button type="button" onClick={() => engine.reloop(id)}>Reloop</button>
          <button type="button" className={deck.loopOn ? 'on' : ''} onClick={() => engine.exitLoop(id)}>Exit</button>
        </div>
      </div>

      <div className="stems">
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
        <Knob label="Trim" caption={unity(deck.trim)} value={deck.trim} onChange={(value) => engine.setTrim(id, value)} onReset={() => engine.setTrim(id, 0.5)} />
        <div className="eq-knob">
          <Knob label="High" caption={deck.eqKill.high ? 'Kill' : unity(deck.eq.high)} value={deck.eq.high} onChange={(value) => engine.setEq(id, 'high', value)} onReset={() => engine.setEq(id, 'high', 0.5)} />
          <button type="button" className={deck.eqKill.high ? 'on' : ''} onClick={() => engine.toggleEqKill(id, 'high')}>Kill</button>
        </div>
        <div className="eq-knob">
          <Knob label="Mid" caption={deck.eqKill.mid ? 'Kill' : unity(deck.eq.mid)} value={deck.eq.mid} onChange={(value) => engine.setEq(id, 'mid', value)} onReset={() => engine.setEq(id, 'mid', 0.5)} />
          <button type="button" className={deck.eqKill.mid ? 'on' : ''} onClick={() => engine.toggleEqKill(id, 'mid')}>Kill</button>
        </div>
        <div className="eq-knob">
          <Knob label="Low" caption={deck.eqKill.low ? 'Kill' : unity(deck.eq.low)} value={deck.eq.low} onChange={(value) => engine.setEq(id, 'low', value)} onReset={() => engine.setEq(id, 'low', 0.5)} />
          <button type="button" className={deck.eqKill.low ? 'on' : ''} onClick={() => engine.toggleEqKill(id, 'low')}>Kill</button>
        </div>
        <Knob
          label="Filter"
          caption={deck.filter < 0.46 ? 'LPF' : deck.filter > 0.54 ? 'HPF' : 'Open'}
          value={deck.filter}
          onChange={(value) => engine.setFilter(id, value)}
          onReset={() => engine.setFilter(id, 0.5)}
        />
        <Vu source={id === 'A' ? 'a' : 'b'} testId={`vu-${id.toLowerCase()}`} />
        <div className="vol">
          <Fader vertical label="Vol" value={deck.fader} onChange={(value) => engine.setFader(id, value)} onReset={() => engine.setFader(id, 0.8)} />
          <button type="button" className={deck.cue ? 'cue on' : 'cue'} onClick={() => engine.toggleChannelCue(id)}>
            Cue
          </button>
        </div>
      </div>

      <div className="pad-bank">
        <div className="pad-modes">
          {(['cues', 'roll', 'sampler', 'jump'] as PadMode[]).map((mode) => (
            <button key={mode} type="button" className={padMode === mode ? 'on' : ''} onClick={() => { setPadMode(mode); setArmed(null) }}>
              {mode === 'cues' ? 'Hot Cue' : mode === 'roll' ? 'Loop Roll' : mode === 'sampler' ? 'Sampler' : 'Jump'}
            </button>
          ))}
        </div>
        {padMode === 'sampler' && armed != null ? (
          <div className="pad-edit">
            <span>Pad {armed + 1} · {engine.pads[armed]?.name || 'Empty'}</span>
            <button type="button" onClick={() => { armedRef.current = armed; fileRef.current?.click() }}>Load file</button>
            <button type="button" onClick={() => onCapture(armed)}>Capture</button>
            <button type="button" onClick={() => onClearSample(armed)}>Clear</button>
          </div>
        ) : null}
        <div className="pad-grid">
          {PAD_COLORS.map((color, index) => (
            <Pad
              key={color}
              id={id}
              index={index}
              mode={padMode}
              color={color}
              onArm={(slot) => setArmed(slot)}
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
      testId={`pitch-${id.toLowerCase()}`}
      onChange={(value) => engine.setPitch(id, value)}
      onReset={() => engine.resetPitch(id)}
    />
  )
}

function padHotkey(id: DeckId, index: number) {
  const base = id === 'A' ? ['1', '2', '3', '4'] : ['7', '8', '9', '0']
  return index < 4 ? base[index] : `⇧${base[index - 4]}`
}

function Clock({ id }: { id: DeckId }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let frame = 0
    const tick = () => {
      const deck = engine.decks[id]
      if (ref.current) ref.current.textContent = `${formatTime(deck.playhead)} / ${formatTime(deck.duration)}`
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [id])
  return <span ref={ref} className="clock" />
}

function Pad({
  id,
  index,
  mode,
  color,
  onArm,
}: {
  id: DeckId
  index: number
  mode: PadMode
  color: string
  onArm: (index: number) => void
}) {
  const deck = engine.decks[id]
  const hold = useRef(0)
  const long = useRef(false)
  const cue = deck.cues[index]
  const pad = engine.pads[index]
  let label = String(index + 1)
  const lit = mode === 'cues' ? cue != null : mode === 'sampler' ? !!pad?.playing : false
  if (mode === 'cues') {
    label = cue == null ? 'Set' : formatTime(cue).slice(0, 5)
  } else if (mode === 'roll') {
    label = formatBeats(ROLL_CHOICES[index])
  } else if (mode === 'sampler') {
    label = pad?.name || 'Empty'
  } else {
    const jump = JUMP_CHOICES[index]
    label = jump > 0 ? `+${jump}` : String(jump)
  }

  function down(event: React.PointerEvent<HTMLButtonElement>) {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    long.current = false
    if (mode === 'cues') {
      hold.current = window.setTimeout(() => {
        long.current = true
        engine.clearCue(id, index)
      }, 480)
      engine.onCuePad(id, index, true)
    } else if (mode === 'roll') {
      engine.loopRoll(id, ROLL_CHOICES[index], true)
    } else if (mode === 'sampler') {
      hold.current = window.setTimeout(() => {
        long.current = true
        onArm(index)
      }, 420)
    }
  }

  function up() {
    window.clearTimeout(hold.current)
    if (mode === 'cues') {
      engine.onCuePad(id, index, false)
      return
    }
    if (mode === 'roll') {
      engine.loopRoll(id, ROLL_CHOICES[index], false)
      return
    }
    if (mode === 'sampler') {
      if (!long.current) engine.triggerPad(index)
      return
    }
    engine.beatJump(id, JUMP_CHOICES[index])
  }

  return (
    <button
      type="button"
      title={`${padHotkey(id, index)} · pad ${index + 1}`}
      className={`pad touch ${lit ? 'lit' : ''}`}
      style={{ '--pad': color } as React.CSSProperties}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(event) => event.preventDefault()}
    >
      <small>{index + 1}</small>
      <b>{label}</b>
      <kbd className="hotkey">{padHotkey(id, index)}</kbd>
    </button>
  )
}
