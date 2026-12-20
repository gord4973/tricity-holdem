export function PowerGate({
  booting,
  progress,
  onPower,
}: {
  booting: boolean
  progress: string
  onPower: () => void
}) {
  return (
    <div className="power-gate">
      <div className="power-card">
        <p className="eyebrow">DeckCraft Pro</p>
        <h2>Power the console</h2>
        <p>The first tap starts the audio engine and crafts six playable demo tracks in this browser. Nothing is uploaded.</p>
        <button type="button" data-testid="power" disabled={booting} onClick={onPower}>
          {booting ? 'Crafting the crate…' : 'Power on'}
        </button>
        {progress ? <p className="note" data-testid="boot-progress">{progress}</p> : null}
      </div>
    </div>
  )
}

const SHORTCUTS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Deck A · left hand',
    rows: [
      ['Q', 'Play / Pause'],
      ['W', 'Cue'],
      ['E', 'Sync'],
      ['1–4', 'Pads 1–4'],
      ['Shift+1–4', 'Pads 5–8'],
      ['A / S', 'Bend slower / faster'],
      ['D', '4-beat loop'],
      ['Shift+D', 'Exit loop'],
      ['Z / X', 'Loop /2 · ×2'],
    ],
  },
  {
    title: 'Deck B · right hand',
    rows: [
      ['P', 'Play / Pause'],
      ['O', 'Cue'],
      ['I', 'Sync'],
      ['7–0', 'Pads 1–4'],
      ['Shift+7–0', 'Pads 5–8'],
      ['K / L', 'Bend slower / faster'],
      ['J', '4-beat loop'],
      ['Shift+J', 'Exit loop'],
      ['N / M', 'Loop /2 · ×2'],
    ],
  },
  {
    title: 'Mixer',
    rows: [
      ['← / →', 'Crossfader step'],
      ['Shift+← / →', 'Full A / full B'],
      ['↓', 'Center crossfader'],
      ['Space', 'Auto Mix'],
      ['F or Tab', 'Library'],
      ['R', 'Record master'],
      ['? or H', 'This guide'],
      ['Esc', 'Close panels'],
    ],
  },
]

export function QuickStart({
  tab,
  onTab,
  hotkeysOn,
  onToggleHotkeys,
  onClose,
  onStarter,
}: {
  tab: 'start' | 'keys'
  onTab: (tab: 'start' | 'keys') => void
  hotkeysOn: boolean
  onToggleHotkeys: () => void
  onClose: () => void
  onStarter: () => void
}) {
  function close() {
    localStorage.setItem('deckcraft-quickstart', '1')
    onClose()
  }
  return (
    <div className="overlay quick" data-testid="quickstart" role="dialog" aria-label="Guide">
      <div className="sheet narrow">
        <header className="sheet-bar">
          <strong>Guide</strong>
          <div className="pair">
            <button type="button" className={tab === 'start' ? 'on' : ''} onClick={() => onTab('start')}>Quick start</button>
            <button type="button" className={tab === 'keys' ? 'on' : ''} data-testid="guide-keys" onClick={() => onTab('keys')}>Shortcuts</button>
            <button type="button" onClick={close}>Close</button>
          </div>
        </header>
        {tab === 'start' ? (
          <>
            <ol className="steps">
              <li>Load a track on Deck A and another on Deck B. Clone copies the same song to the other deck, playhead lined up, so you can phase and juggle.</li>
              <li>Press Play, then Sync on the incoming deck. In Guided mode the key badge and beat arrows tell you if the blend is safe.</li>
              <li>Drag the vinyl to scratch. The outer rim is a temporary pitch bend. Scroll a knob or fader with the mouse wheel, and double-click to reset it.</li>
              <li>Kill a stem, drop a sampler pad, or press Auto Mix. Record captures the master, then Share sends it to Files or the cloud.</li>
            </ol>
            <div className="pair">
              <button type="button" className="go" data-testid="starter-pair" onClick={onStarter}>
                Load a starter pair
              </button>
              <button type="button" onClick={close}>I’ll explore</button>
            </div>
          </>
        ) : (
          <div className="guide-body" data-testid="shortcuts">
            <div className="key-grid">
              {SHORTCUTS.map((group) => (
                <section key={group.title}>
                  <h3>{group.title}</h3>
                  <dl>
                    {group.rows.map(([key, label]) => (
                      <div key={key}>
                        <dt><kbd>{key}</kbd></dt>
                        <dd>{label}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
            <p>
              Hotkeys ignore the library search and any text field. Number keys follow the pad mode you have selected (hot cue, loop roll, sampler, or beat jump).
            </p>
            <p>
              On a Windows PC, open this page in Chrome or Edge and use the Install icon in the address bar for a standalone app. In Routing, send the master to speakers and cue to headphones when the browser can pick separate devices.
            </p>
            <div className="pair">
              <button type="button" className={hotkeysOn ? 'on' : ''} onClick={onToggleHotkeys}>
                {hotkeysOn ? 'Hotkeys on' : 'Hotkeys off'}
              </button>
              <button type="button" onClick={close}>Close</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
