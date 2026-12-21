import type { DeckId, PadMode, ReleaseKind, SamplerPlay } from './audio/types'
import { JUMP_CHOICES, ROLL_CHOICES } from './audio/types'
import { engine } from './studio'

export const performanceMode: Record<DeckId, PadMode> = { A: 'cues', B: 'cues' }
export const samplerPlay: Record<DeckId, SamplerPlay> = { A: 'single', B: 'single' }

const A_PADS: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 }
const B_PADS: Record<string, number> = { Digit7: 0, Digit8: 1, Digit9: 2, Digit0: 3 }

type Hold =
  | { kind: 'pad'; id: DeckId; index: number }
  | { kind: 'cue'; id: DeckId }
  | { kind: 'bend'; id: DeckId }

export function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el || typeof el.closest !== 'function') return false
  if (el.isContentEditable) return true
  return !!el.closest('input, textarea, select, [contenteditable="true"]')
}

export type HotkeyActions = {
  hotkeysOn: () => boolean
  powered: () => boolean
  toggleLibrary: () => void
  toggleGuide: () => void
  closeOverlays: () => void
  toggleRecord: () => void
}

export function bindHotkeys(actions: HotkeyActions) {
  const holds = new Map<string, Hold>()

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat || isTypingTarget(event.target) || holds.has(event.code)) return
    if (event.code === 'Escape') {
      actions.closeOverlays()
      return
    }
    if (!actions.hotkeysOn()) return
    if (handleGlobal(event)) return
    if (!actions.powered()) return
    handleDeck(event)
  }

  const onKeyUp = (event: KeyboardEvent) => {
    const hold = holds.get(event.code)
    if (!hold) return
    holds.delete(event.code)
    if (hold.kind === 'cue') engine.cueUp(hold.id)
    else if (hold.kind === 'bend') {
      if (!stillBending(hold.id)) engine.endBend(hold.id)
    } else pressPad(hold.id, hold.index, false)
  }

  function stillBending(id: DeckId) {
    for (const hold of holds.values()) {
      if (hold.kind === 'bend' && hold.id === id) return true
    }
    return false
  }

  function handleGlobal(event: KeyboardEvent) {
    if (event.key === '?' || event.code === 'KeyH' || (event.code === 'Slash' && event.shiftKey)) {
      event.preventDefault()
      actions.toggleGuide()
      return true
    }
    if (event.code === 'Tab' || event.code === 'KeyF') {
      event.preventDefault()
      actions.toggleLibrary()
      return true
    }
    if (event.code === 'KeyR' && event.shiftKey) {
      event.preventDefault()
      engine.toggleReverse('A')
      return true
    }
    if (event.code === 'KeyR') {
      event.preventDefault()
      if (actions.powered()) actions.toggleRecord()
      else engine.flash('Power on before recording.')
      return true
    }
    if (event.code === 'KeyL' && !event.shiftKey && event.altKey) {
      event.preventDefault()
      engine.setNeedleLock(!engine.needleLock)
      return true
    }
    if (event.code === 'Space') {
      event.preventDefault()
      if (engine.automixing) engine.cancelAutomix()
      else engine.startAutomix()
      return true
    }
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight' || event.code === 'ArrowDown') {
      event.preventDefault()
      if (event.code === 'ArrowDown') engine.setCrossfader(0.5, true)
      else if (event.shiftKey) engine.setCrossfader(event.code === 'ArrowLeft' ? 0 : 1, true)
      else engine.setCrossfader(engine.crossfader + (event.code === 'ArrowLeft' ? -0.05 : 0.05), true)
      return true
    }
    return false
  }

  function handleDeck(event: KeyboardEvent) {
    const code = event.code
    const base = A_PADS[code] ?? B_PADS[code]
    if (base != null) {
      event.preventDefault()
      const id: DeckId = code in A_PADS ? 'A' : 'B'
      const index = base + (event.shiftKey ? 4 : 0)
      holds.set(code, { kind: 'pad', id, index })
      pressPad(id, index, true)
      return
    }
    const run = DECK_KEYS[code]
    if (!run) return
    event.preventDefault()
    const hold = run(event.shiftKey)
    if (hold) holds.set(code, hold)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    engine.endBend('A')
    engine.endBend('B')
    engine.cueUp('A')
    engine.cueUp('B')
  }
}

function pressPad(id: DeckId, index: number, down: boolean) {
  const mode = performanceMode[id]
  if (mode === 'cues') engine.onCuePad(id, index, down)
  else if (mode === 'roll') engine.loopRoll(id, ROLL_CHOICES[index], down)
  else if (down && mode === 'sampler') engine.triggerPad(index, samplerPlay[id] === 'continuous')
  else if (down && mode === 'jump') engine.beatJump(id, JUMP_CHOICES[index])
  else if (mode === 'release') {
    if (down) engine.startRelease(id, RELEASE_KINDS[index])
    else engine.stopRelease(id)
  }
}

const RELEASE_KINDS: ReleaseKind[] = ['brake-short', 'brake-long', 'spin-short', 'spin-long', 'echo', 'build', 'mute', 'duck']

const DECK_KEYS: Record<string, (shift: boolean) => Hold | null> = {
  KeyQ: () => {
    engine.togglePlay('A')
    return null
  },
  KeyW: () => {
    engine.cueDown('A')
    return { kind: 'cue', id: 'A' }
  },
  KeyE: () => {
    engine.sync('A')
    return null
  },
  KeyA: () => {
    engine.bend('A', -0.08)
    return { kind: 'bend', id: 'A' }
  },
  KeyS: () => {
    engine.bend('A', 0.08)
    return { kind: 'bend', id: 'A' }
  },
  KeyD: (shift) => {
    if (shift) engine.exitLoop('A')
    else engine.setAutoLoop('A', 4)
    return null
  },
  KeyZ: () => {
    engine.loopHalve('A')
    return null
  },
  KeyX: () => {
    engine.loopDouble('A')
    return null
  },
  KeyP: () => {
    engine.togglePlay('B')
    return null
  },
  KeyO: () => {
    engine.cueDown('B')
    return { kind: 'cue', id: 'B' }
  },
  KeyI: () => {
    engine.sync('B')
    return null
  },
  KeyK: () => {
    engine.bend('B', -0.08)
    return { kind: 'bend', id: 'B' }
  },
  KeyL: () => {
    engine.bend('B', 0.08)
    return { kind: 'bend', id: 'B' }
  },
  KeyJ: (shift) => {
    if (shift) engine.exitLoop('B')
    else engine.setAutoLoop('B', 4)
    return null
  },
  KeyN: () => {
    engine.loopHalve('B')
    return null
  },
  KeyM: () => {
    engine.loopDouble('B')
    return null
  },
}
