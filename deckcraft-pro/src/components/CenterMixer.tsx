import { useEffect, useRef } from 'react'
import { bpmCompatible, formatBeats, harmonicLabel, harmonicRelation, harmonicTone } from '../audio/camelot'
import type { AutomixStyle, DeckId, FxType } from '../audio/types'
import { FX_DIVISIONS } from '../audio/types'
import { engine } from '../studio'
import { Fader, Knob, Vu } from './controls'
import { WaveformStack } from './WaveformStack'

const FX_TYPES: { id: FxType; label: string }[] = [
  { id: 'echo', label: 'Echo' },
  { id: 'reverb', label: 'Reverb' },
  { id: 'flanger', label: 'Flanger' },
  { id: 'phaser', label: 'Phaser' },
  { id: 'bitcrush', label: 'Crush' },
  { id: 'filter', label: 'Sweep' },
]

export function CenterMixer({ guided, onOpenLibrary }: { guided: boolean; onOpenLibrary: (deck: DeckId) => void }) {
  const audibleLeft = engine.hamster ? 'B' : 'A'
  const audibleRight = engine.hamster ? 'A' : 'B'
  return (
    <section className={`center ${guided ? 'is-guided' : ''}`}>
      {guided ? <Coach /> : null}
      <WaveformStack onOpenLibrary={onOpenLibrary} />
      <div className="xf-block">
        <div className="xf-labels">
          <span className={audibleLeft === 'A' ? 'a' : 'b'}>{audibleLeft}</span>
          <em title="Crossfader (Left / Right, Shift snaps, Down centers)">Crossfader <kbd className="hotkey">← →</kbd></em>
          <span className={audibleRight === 'A' ? 'a' : 'b'}>{audibleRight}</span>
        </div>
        <Fader
          testId="crossfader"
          helpId="crossfader"
          value={engine.crossfader}
          showCenter
          accent={engine.crossfader < 0.5 ? '#00e5ff' : '#ff2e93'}
          onChange={(value) => engine.setCrossfader(value, true)}
          onReset={() => engine.setCrossfader(0.5, true)}
        />
        <div className="xf-options" data-help="curves">
          {(['smooth', 'power', 'sharp'] as const).map((curve) => (
            <button key={curve} type="button" className={engine.curve === curve ? 'on' : ''} onClick={() => engine.setCurve(curve)}>
              {curve === 'smooth' ? 'Smooth' : curve === 'power' ? 'Power' : 'Cut'}
            </button>
          ))}
          <button type="button" className={engine.hamster ? 'on' : ''} data-help="reverse" onClick={() => engine.setHamster(!engine.hamster)}>
            Reverse
          </button>
        </div>
      </div>
      <div className="fx-row">
        <FxUnit index={0} />
        <FxUnit index={1} />
      </div>
      <div className="mix-bottom">
        <div className="cue-box" data-help="cue-pfl">
          <header>Cue / PFL</header>
          <div className="pair">
            <button type="button" className={engine.decks.A.cue ? 'on a' : ''} onClick={() => engine.toggleChannelCue('A')}>Deck A</button>
            <button type="button" className={engine.decks.B.cue ? 'on b' : ''} onClick={() => engine.toggleChannelCue('B')}>Deck B</button>
          </div>
          <button type="button" className={engine.cueSampler ? 'on' : ''} onClick={() => engine.toggleSamplerCue()}>Sampler</button>
          <div className="cue-knobs">
            <Knob label="Mix" helpId="cue-mix" caption={engine.cueMaster > 0.85 ? 'Mst' : engine.cueMaster < 0.15 ? 'Cue' : 'Blend'} value={engine.cueMaster} onChange={(value) => engine.setCueMaster(value)} onReset={() => engine.setCueMaster(1)} />
            <Knob label="Level" helpId="cue-level" caption={`${Math.round(engine.cueVolume * 100)}`} value={engine.cueVolume} onChange={(value) => engine.setCueVolume(value)} onReset={() => engine.setCueVolume(0.85)} />
          </div>
        </div>
        <div className="master-box" data-help="master">
          <header>Master</header>
          <div className="master-meters">
            <Vu source="l" testId="vu-l" />
            <Fader vertical label="Master" value={engine.master} onChange={(value) => engine.setMaster(value)} onReset={() => engine.setMaster(0.85)} testId="master-fader" helpId="master-fader" />
            <Vu source="r" testId="vu-r" />
          </div>
        </div>
        <div className="auto-box" data-help="automix">
          <header>Auto Mix</header>
          <div className="pair">
            {(['smooth', 'bass', 'filter'] as AutomixStyle[]).map((style) => (
              <button
                key={style}
                type="button"
                className={engine.automixStyle === style ? 'on' : ''}
                onClick={() => {
                  engine.automixStyle = style
                  engine.emit()
                }}
              >
                {style === 'smooth' ? 'Fade' : style === 'bass' ? 'Bass' : 'Filter'}
              </button>
            ))}
          </div>
          <div className="pair">
            {[8, 16, 32].map((beats) => (
              <button
                key={beats}
                type="button"
                className={engine.automixBeats === beats ? 'on' : ''}
                onClick={() => {
                  engine.automixBeats = beats
                  engine.emit()
                }}
              >
                {beats}
              </button>
            ))}
          </div>
          <button type="button" title="Auto Mix (Space)" className={engine.automixing ? 'on go' : 'go'} data-testid="automix" onClick={() => (engine.automixing ? engine.cancelAutomix() : engine.startAutomix())}>
            <span>{engine.automixing ? 'Cancel' : 'Auto Mix'}</span>
            <kbd className="hotkey">Space</kbd>
          </button>
        </div>
      </div>
    </section>
  )
}

function FxUnit({ index }: { index: 0 | 1 }) {
  const fx = engine.fx[index]
  return (
    <div className={`fx ${fx.on ? 'on' : ''}`} data-help={`fx-${index + 1}`}>
      <header>
        <b>FX {index + 1}</b>
        <div className="pair">
          {(['A', 'B', 'master'] as const).map((assign) => (
            <button key={assign} type="button" className={fx.assign === assign ? 'on' : ''} onClick={() => engine.setFx(index, { assign })}>
              {assign === 'master' ? 'M' : assign}
            </button>
          ))}
        </div>
      </header>
      <div className="fx-type">
        {FX_TYPES.map((type) => (
          <button key={type.id} type="button" className={fx.type === type.id ? 'on' : ''} onClick={() => engine.setFx(index, { type: type.id })}>
            {type.label}
          </button>
        ))}
      </div>
      <div className="fx-bottom">
        <label>
          Time
          <select value={fx.division} onChange={(event) => engine.setFx(index, { division: Number(event.target.value) })}>
            {FX_DIVISIONS.map((division) => (
              <option key={division} value={division}>
                {formatBeats(division)}
              </option>
            ))}
          </select>
        </label>
        <Knob label="Wet" caption={`${Math.round(fx.mix * 100)}`} value={fx.mix} onChange={(value) => engine.setFx(index, { mix: value })} onReset={() => engine.setFx(index, { mix: 0.35 })} />
        <button type="button" className={fx.on ? 'on' : ''} onClick={() => engine.setFx(index, { on: !fx.on })}>
          {fx.on ? 'On' : 'Off'}
        </button>
      </div>
    </div>
  )
}

function Coach() {
  const phaseRef = useRef<HTMLElement>(null)
  const hintRef = useRef<HTMLElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const a = engine.decks.A
      const b = engine.decks.B
      const relation = a.loaded && b.loaded ? harmonicRelation(a.key, b.key) : 'unknown'
      const tone = harmonicTone(relation)
      if (phaseRef.current) {
        phaseRef.current.dataset.tone = tone
        let arrows = 'Load both decks to see harmonic match'
        if (a.loaded && b.loaded) {
          const error = a.playing || b.playing ? engine.phaseError('B', 'A') : 0
          const ms = Math.round(Math.abs(error) * 1000)
          const align = ms <= 18 ? '▼ aligned' : error > 0 ? `→ B late ${ms}ms` : `← A late ${ms}ms`
          arrows = `${a.key} · ${b.key}  ${harmonicLabel(relation)}   ${align}`
        }
        phaseRef.current.textContent = arrows
      }
      if (hintRef.current) {
        hintRef.current.textContent = hintFor(relation)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div className="coach" data-testid="coach" data-help="harmonic">
      <i className="phase" ref={phaseRef} />
      <em ref={hintRef} />
    </div>
  )
}

function hintFor(relation: ReturnType<typeof harmonicRelation>) {
  const a = engine.decks.A
  const b = engine.decks.B
  if (!a.loaded || !b.loaded) return 'Pick two tracks from Library, then press Play and Sync.'
  const playing = a.playing ? a : b.playing ? b : a
  const incoming = playing === a ? b : a
  const incomingId = playing === a ? 'B' : 'A'
  if (!bpmCompatible(incoming.originalBpm, playing.effectiveBpm)) {
    return `Tempo is outside an easy mix. Press Sync on Deck ${incomingId}.`
  }
  if (a.playing && b.playing) {
    const error = engine.phaseError('B', 'A')
    const ms = Math.round(Math.abs(error) * 1000)
    if (ms > 18) {
      const late = error > 0 ? 'B' : 'A'
      return `Deck ${late} is ${ms} ms late. Nudge its jog forward until the arrows line up.`
    }
  }
  if (relation === 'clash') return 'These keys clash. Ride the filter or pick a Camelot neighbor.'
  if (relation === 'energy') return 'Energy shift. A filter sweep will make the blend feel intentional.'
  if (!incoming.playing) return `Deck ${incomingId} is ready. Sync it, cue it, then blend with the crossfader.`
  return 'Beats are close. Try a 16-beat bass swap with Auto Mix.'
}
