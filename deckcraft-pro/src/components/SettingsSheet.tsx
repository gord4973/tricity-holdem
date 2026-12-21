import { useSyncExternalStore } from 'react'
import { engine } from '../studio'
import { exportSettings, importSettings, readSettings, settingsRevision, subscribeSettings, updateSettings } from '../lib/settings'

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  useSyncExternalStore(subscribeSettings, settingsRevision, settingsRevision)
  if (!open) return null
  const settings = readSettings()
  return (
    <div className="overlay" data-testid="settings-panel" role="dialog" aria-label="Settings">
      <div className="sheet settings-sheet">
        <header className="sheet-bar">
          <strong>Settings</strong>
          <button type="button" onClick={onClose}>Close</button>
        </header>
        <label className="check"><input type="checkbox" data-testid="setting-needle" checked={settings.needleLock} onChange={(event) => { updateSettings({ needleLock: event.target.checked }); engine.applySettings() }} /> Needle Lock while playing</label>
        <label className="check"><input type="checkbox" data-testid="setting-autocue" checked={settings.autoCue} onChange={(event) => { updateSettings({ autoCue: event.target.checked }); engine.applySettings() }} /> Auto Cue at the first sound</label>
        <label className="check"><input type="checkbox" data-testid="setting-loadlock" checked={settings.loadLock} onChange={(event) => { updateSettings({ loadLock: event.target.checked }); engine.applySettings() }} /> Load Lock on a playing deck</label>
        <label className="check"><input type="checkbox" checked={settings.timeRemaining} onChange={(event) => updateSettings({ timeRemaining: event.target.checked })} /> Show remaining time</label>
        <div className="pair">
          <button type="button" onClick={() => download(exportSettings())}>Export My Settings</button>
          <label className="file-btn">
            Import My Settings
            <input className="sr-only" type="file" accept="application/json,.json" onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void file.text().then((text) => {
                importSettings(text)
                engine.applySettings()
                engine.flash('Settings imported.')
              }).catch(() => engine.flash('Could not import those settings.'))
            }} />
          </label>
        </div>
      </div>
    </div>
  )
}

function download(text: string) {
  const blob = new Blob([text], { type: 'application/json' })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = 'deckcraft-settings.json'
  link.click()
  URL.revokeObjectURL(href)
}
