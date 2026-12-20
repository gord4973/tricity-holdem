import type { BusSource, OutputMode } from '../audio/types'
import { useEngineRevision } from '../hooks'
import { engine } from '../studio'

const SOURCES: { id: BusSource; label: string }[] = [
  { id: 'master', label: 'Master mix' },
  { id: 'A', label: 'Deck A' },
  { id: 'B', label: 'Deck B' },
  { id: 'cue', label: 'Staging / Cue' },
  { id: 'sampler', label: 'Sampler' },
]

export function RoutingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEngineRevision()
  if (!open) return null
  return (
    <div className="overlay" data-testid="routing-panel" role="dialog" aria-label="Audio routing">
      <div className="sheet narrow">
        <header className="sheet-bar">
          <strong>Audio routing</strong>
          <button type="button" onClick={onClose}>Close</button>
        </header>
        <div className="route-body">
          <div className="mode-picks">
            {(
              [
                ['standard', 'Standard stereo'],
                ['split', 'DJ split-cue'],
                ['multi', 'Multi-output'],
              ] as [OutputMode, string][]
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={engine.outputMode === mode ? 'on' : ''}
                onClick={() => {
                  engine.setOutputMode(mode)
                  localStorage.setItem('deckcraft-output', mode)
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="note">{describe(engine.outputMode)}</p>
          {engine.outputMode === 'multi' ? (
            <div className="device-grid">
              <BusEditor title="Master bus" source={engine.masterSource} device={engine.masterDevice} onSource={(source) => engine.setBusSource('master', source)} onDevice={(id) => void engine.setDevice('master', id)} />
              <BusEditor title="Cue / staging" source={engine.cueSource} device={engine.cueDevice} onSource={(source) => engine.setBusSource('cue', source)} onDevice={(id) => void engine.setDevice('cue', id)} />
              <BusEditor title="Booth monitor" source={engine.boothSource} device={engine.boothDevice} onSource={(source) => engine.setBusSource('booth', source)} onDevice={(id) => void engine.setDevice('booth', id)} />
              <button type="button" onClick={() => void engine.scanDevices()}>Scan devices</button>
            </div>
          ) : null}
          {engine.routingNote ? <p className="note">{engine.routingNote}</p> : null}
          <article className="guide">
            <h3>iPad Pro audio setup</h3>
            <p><b>Speakers, Bluetooth, or USB stereo.</b> Standard Stereo sends the master mix to whatever iPadOS is using: the built-in speakers, one Bluetooth device, or a USB-C interface. iPadOS plays a single Bluetooth audio stream, so a Bluetooth speaker and Bluetooth headphones cannot be two independent feeds at once.</p>
            <p><b>DJ split-cue cable.</b> Split-Cue sums the master to the left channel and the cue mix to the right. A USB-C splitter, or the stereo pair on a USB-C interface, puts the floor on the left and your headphones on the right with no second-device latency. Turn Cue on for the deck you are preparing, then move the Cue/Master knob toward Cue to hear it on the right. This is the zero-latency headphone setup that works today on iPad Pro.</p>
            <p><b>Separate devices.</b> Multi-output uses <code>enumerateDevices</code> and <code>setSinkId</code> where the browser allows it, which is typical on desktop Chromium and not on iPadOS Safari. When the browser cannot assign devices, DeckCraft stays on Split-Cue and says so. A USB-C interface that shows up as one stereo device still works in Standard or Split-Cue. Scanning asks for microphone permission only so the browser will reveal output names. The microphone is stopped immediately and is never recorded.</p>
          </article>
        </div>
      </div>
    </div>
  )
}

function describe(mode: OutputMode) {
  if (mode === 'split') return 'Left channel is the master. Right channel is the cue mix. Use a DJ splitter on USB-C.'
  if (mode === 'multi') return 'Assign each bus to an output device when this browser supports setSinkId.'
  return 'Master left and right play together. The Cue/Master knob blends headphone cue into that mix.'
}

function BusEditor({
  title,
  source,
  device,
  onSource,
  onDevice,
}: {
  title: string
  source: BusSource
  device: string
  onSource: (source: BusSource) => void
  onDevice: (id: string) => void
}) {
  return (
    <label className="bus">
      <span>{title}</span>
      <select value={source} aria-label={`${title} source`} onChange={(event) => onSource(event.target.value as BusSource)}>
        {SOURCES.map((item) => (
          <option key={item.id} value={item.id}>{item.label}</option>
        ))}
      </select>
      <select value={device} aria-label={`${title} device`} onChange={(event) => onDevice(event.target.value)} disabled={!engine.sinkSupported}>
        <option value="">Default output</option>
        {engine.devices.map((item) => (
          <option key={item.deviceId} value={item.deviceId}>{item.label}</option>
        ))}
      </select>
    </label>
  )
}
