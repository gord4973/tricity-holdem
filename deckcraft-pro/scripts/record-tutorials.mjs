/**
 * Record a short live-console demo for every videoTopicId in the feature catalog.
 *
 * Requires a running DeckCraft Pro server, Google Chrome, ffmpeg, and playwright-core.
 * playwright-core is intentionally not a package.json dependency.
 *
 *   node scripts/record-tutorials.mjs
 *   node scripts/record-tutorials.mjs video-play video-crossfader
 */
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public/manual/videos')
const BASE = process.env.DECKCRAFT_URL || 'http://127.0.0.1:4173/'
const ONLY = new Set(process.argv.slice(2))

const catalogSource = readFileSync(join(ROOT, 'src/data/featureCatalog.ts'), 'utf8')
const TOPIC_IDS = [...new Set([...catalogSource.matchAll(/videoTopicId: '([^']+)'/g)].map((match) => match[1]))]

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr.on('data', (chunk) => { err += chunk })
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited ${code}: ${err.slice(-400)}`))))
  })
}

async function caption(page, text) {
  await page.evaluate((value) => {
    const node = document.getElementById('tutorial-caption')
    if (node) node.textContent = value
  }, text)
}

async function point(page, locator) {
  await locator.first().waitFor({ state: 'visible', timeout: 8000 })
  const box = await locator.first().boundingBox()
  if (!box) throw new Error('Missing target for pointer')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 })
  return box
}

async function tap(page, locator) {
  await point(page, locator)
  await locator.first().click({ force: true })
  await page.waitForTimeout(280)
}

async function drag(page, locator, dx, dy) {
  const box = await point(page, locator)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 14 })
  await page.mouse.up()
  await page.waitForTimeout(240)
}

async function hold(page, locator, ms) {
  const box = await point(page, locator)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(ms)
  await page.mouse.up()
}

async function ensurePlaying(page, deck) {
  const button = page.getByTestId(`play-${deck}`)
  if (!/pause/i.test(await button.innerText())) await tap(page, button)
}

async function ensurePaused(page, deck) {
  const button = page.getByTestId(`play-${deck}`)
  if (/pause/i.test(await button.innerText())) await tap(page, button)
}

async function closeSheets(page) {
  for (let i = 0; i < 4; i++) {
    const open = await page.locator('[data-testid="library-panel"], [data-testid="routing-panel"], [data-testid="recorder-panel"], [data-testid="quickstart"], [data-testid="owner-manual"]').count()
    if (!open) break
    await page.keyboard.press('Escape')
    await page.waitForTimeout(120)
  }
  if (await page.getByTestId('owner-manual').count()) await page.getByTestId('manual-close').click()
}

async function reset(page) {
  await closeSheets(page)
  await ensurePaused(page, 'a')
  await ensurePaused(page, 'b')
  await page.getByTestId('mode-guided').click()
  const quantize = page.locator('[data-help="quantize"]')
  if (!(await quantize.getAttribute('class'))?.includes('on')) await quantize.click()
  const keys = page.getByTestId('hotkeys')
  if (!(await keys.getAttribute('class'))?.includes('on')) await keys.click()
  for (const unit of [1, 2]) {
    const off = page.locator(`[data-help="fx-${unit}"] button`).filter({ hasText: /^On$/ })
    if (await off.count()) await off.click()
  }
  const automix = page.getByTestId('automix')
  if (/cancel/i.test(await automix.innerText())) await automix.click()
  await page.locator('[data-help="crossfader"]').dblclick().catch(() => undefined)
  await page.waitForTimeout(150)
}

async function installOverlay(page) {
  await page.evaluate(() => {
    if (document.getElementById('tutorial-ring')) return
    const ring = document.createElement('div')
    ring.id = 'tutorial-ring'
    ring.style.cssText = [
      'position:fixed', 'width:42px', 'height:42px', 'margin:0', 'border-radius:999px',
      'border:3px solid #00e5ff', 'box-shadow:0 0 0 6px rgba(0,229,255,0.22), 0 0 22px rgba(0,229,255,0.95)',
      'pointer-events:none', 'z-index:99999', 'transform:translate(-50%,-50%)', 'left:40px', 'top:40px',
    ].join(';')
    const captionNode = document.createElement('div')
    captionNode.id = 'tutorial-caption'
    captionNode.style.cssText = [
      'position:fixed', 'left:50%', 'bottom:16px', 'transform:translateX(-50%)', 'z-index:99999',
      'max-width:min(860px, calc(100vw - 32px))', 'padding:8px 16px', 'border-radius:999px',
      'background:rgba(4,16,22,0.92)', 'color:#e8fbff', 'border:1px solid rgba(0,229,255,0.55)',
      'font:600 16px Outfit, sans-serif', 'text-align:center', 'pointer-events:none',
    ].join(';')
    document.body.append(ring, captionNode)
    window.addEventListener('mousemove', (event) => {
      ring.style.left = `${event.clientX}px`
      ring.style.top = `${event.clientY}px`
    })
  })
}

async function boot(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByTestId('power').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="boot-state"]')?.textContent === 'ready', null, { timeout: 45000 })
  if (await page.getByTestId('quickstart').count()) {
    await page.getByTestId('starter-pair').click()
    await page.getByTestId('quickstart').waitFor({ state: 'hidden' })
  }
  await page.waitForFunction(() => document.body.innerText.includes('Midnight Pulse'), null, { timeout: 20000 })
  await installOverlay(page)
}

async function openLibrary(page) {
  await tap(page, page.getByTestId('library'))
  await page.getByTestId('library-panel').waitFor()
  await tap(page, page.getByTestId('library-tab'))
  const search = page.locator('[data-help="library-search"]')
  await search.waitFor({ state: 'visible', timeout: 8000 })
  await search.fill('')
  const all = page.getByTestId('filter-all')
  if (await all.count()) await all.click()
  await page.getByTestId('track-midnight-pulse').waitFor()
}

async function openRouting(page) {
  await tap(page, page.getByTestId('routing'))
  await page.getByTestId('routing-panel').waitFor()
}

async function openRecord(page) {
  await tap(page, page.getByTestId('record'))
  await page.getByTestId('recorder-panel').waitFor()
}

async function pro(page) {
  await tap(page, page.getByTestId('mode-pro'))
}

const DEMOS = {
  'video-guided-mode': {
    caption: 'Tap Guided. The coaching banner stays on while you learn.',
    async run(page) {
      await tap(page, page.getByTestId('mode-pro'))
      await caption(page, 'Pro hides the banner. Tap Guided to bring the coaching back.')
      await tap(page, page.getByTestId('mode-guided'))
      await point(page, page.getByTestId('coach'))
    },
  },
  'video-pro-mode': {
    caption: 'Tap Pro to reveal pitch range, Key Lock, Slip, and Brake.',
    async run(page) {
      await pro(page)
      await point(page, page.locator('[data-help="pitch-range-a"]'))
      await caption(page, 'The extra Pro switches appear under each deck readout.')
    },
  },
  'video-quantize': {
    caption: 'Quantize snaps loops and jumps to the beat grid.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="quantize"]'))
      await caption(page, 'Turn Quantize back on so a slightly early tap still lands in time.')
      await tap(page, page.locator('[data-help="quantize"]'))
      await tap(page, page.locator('[data-help="loops-a"] button').filter({ hasText: /^4/ }))
    },
  },
  'video-hotkeys': {
    caption: 'Keys turns desktop shortcuts on. Leave it lit when you mix with a keyboard.',
    async run(page) {
      await tap(page, page.getByTestId('hotkeys'))
      await caption(page, 'Keys is off, so Q will not start the deck.')
      await tap(page, page.getByTestId('hotkeys'))
      await caption(page, 'Keys is on. Press Q to play Deck A.')
      await point(page, page.getByTestId('play-a'))
      await page.keyboard.press('q')
      await page.waitForTimeout(700)
    },
  },
  'video-library': {
    caption: 'Tap Library to open the song list and load a deck.',
    async run(page) {
      await openLibrary(page)
      await point(page, page.getByTestId('track-midnight-pulse'))
      await caption(page, 'Load the next song onto the quiet deck, then close Library.')
      await tap(page, page.getByTestId('library-panel').getByRole('button', { name: 'Close' }))
    },
  },
  'video-routing': {
    caption: 'Routing chooses where the master mix and headphone cue are sent.',
    async run(page) {
      await openRouting(page)
      await tap(page, page.getByRole('button', { name: 'DJ split-cue' }))
      await caption(page, 'Standard stereo is the safe start. Split-cue separates the ears.')
      await tap(page, page.getByRole('button', { name: 'Standard stereo' }))
    },
  },
  'video-record': {
    caption: 'Record captures the master mix on this device.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await openRecord(page)
      await tap(page, page.getByTestId('rec-toggle'))
      await caption(page, 'The recorder is capturing the master. Stop when the take is finished.')
      await page.waitForTimeout(1600)
      await tap(page, page.getByTestId('rec-toggle'))
    },
  },
  'video-guide': {
    caption: 'Guide is the short quick-start card and the shortcut cheat sheet.',
    async run(page) {
      await tap(page, page.getByTestId('guide'))
      await page.getByTestId('quickstart').waitFor()
      await tap(page, page.getByTestId('guide-keys'))
      await caption(page, 'Shortcuts lists the keys. Close Guide to return to the console.')
    },
  },
  'video-manual': {
    caption: 'Manual opens the illustrated owner’s manual.',
    async run(page) {
      await tap(page, page.getByTestId('manual'))
      await page.getByTestId('owner-manual').waitFor()
      await caption(page, 'Search a control, or open Video Tutorials to watch every feature.')
      await tap(page, page.getByTestId('manual-videos'))
      await page.getByTestId('video-gallery').waitFor()
      await page.waitForTimeout(500)
    },
  },
  'video-readout': {
    caption: 'The readout shows title, BPM, key, pitch, and play time.',
    async run(page) {
      await point(page, page.locator('[data-help="readout-a"]'))
      await ensurePlaying(page, 'a')
      await caption(page, 'Watch BPM and key before you blend. The clock moves while the deck plays.')
      await page.waitForTimeout(1200)
    },
  },
  'video-pitch': {
    caption: 'Drag the Pitch fader to speed the song up or slow it down.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await drag(page, page.getByTestId('pitch-a'), 0, -36)
      await caption(page, 'Up is faster, down is slower. Double-tap the fader to reset.')
      await page.getByTestId('pitch-a').dblclick()
    },
  },
  'video-platter': {
    caption: 'Drag the middle of the platter to scratch the record.',
    async run(page) {
      await ensurePlaying(page, 'a')
      const jog = page.getByTestId('jog-a')
      const box = await point(page, jog)
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.down()
      await page.mouse.move(x + 46, y + 10, { steps: 10 })
      await page.mouse.move(x - 40, y - 8, { steps: 10 })
      await page.mouse.up()
      await caption(page, 'The outer rim nudges tempo for a moment. Release and the tempo returns.')
      await page.mouse.move(box.x + box.width * 0.86, y)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width * 0.86, y + 28, { steps: 8 })
      await page.mouse.up()
    },
  },
  'video-cue': {
    caption: 'Hold Cue to preview from the cue point, then release to return.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await page.waitForTimeout(600)
      await hold(page, page.getByTestId('cue-a'), 1400)
      await caption(page, 'Cue jumped back and previewed while the button was held.')
    },
  },
  'video-play': {
    caption: 'Tap Play to start the deck. Tap again to pause.',
    async run(page) {
      await tap(page, page.getByTestId('play-a'))
      await caption(page, 'Deck A is playing. Tap Play again to pause.')
      await page.waitForTimeout(900)
      await tap(page, page.getByTestId('play-a'))
    },
  },
  'video-sync': {
    caption: 'Sync matches this deck’s tempo to the master deck.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await drag(page, page.getByTestId('pitch-b'), 0, -28)
      await tap(page, page.getByTestId('play-b'))
      await caption(page, 'Deck B was off tempo. Tap Sync so the beats can stay together.')
      await tap(page, page.locator('[data-help="sync-b"]'))
    },
  },
  'video-tap': {
    caption: 'Tap Tempo sets BPM by tapping along with the beat.',
    async run(page) {
      const tapButton = page.locator('[data-help="tap-a"]')
      for (let i = 0; i < 4; i++) {
        await tap(page, tapButton)
        await page.waitForTimeout(420)
      }
      await caption(page, 'Four steady taps write a tempo onto the deck.')
    },
  },
  'video-clone': {
    caption: 'Clone copies this deck to the other side, playhead lined up.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.getByTestId('clone-to-b'))
      await caption(page, 'Deck B now holds the same song, ready for a phase or instant double.')
      await point(page, page.locator('[data-help="readout-b"]'))
    },
  },
  'video-beat-jump': {
    caption: 'Beat Jump hops forward or back by whole beats.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="jumps-a"] button').filter({ hasText: '+4' }))
      await caption(page, 'The playhead jumped four beats ahead.')
      await tap(page, page.locator('[data-help="jumps-a"] button').filter({ hasText: '-4' }))
    },
  },
  'video-auto-loop': {
    caption: 'Tap a loop length to repeat that many beats.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="loops-a"] button').filter({ hasText: /^4/ }))
      await caption(page, 'A 4-beat loop is holding the phrase so you can prepare the next move.')
      await page.waitForTimeout(900)
    },
  },
  'video-loop-in': {
    caption: 'Loop In marks the start of a manual loop.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="loop-in-a"]'))
      await caption(page, 'The loop start is set. Mark Loop Out when the phrase should end.')
    },
  },
  'video-loop-out': {
    caption: 'Loop Out closes the manual loop and starts repeating it.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="loop-in-a"]'))
      await page.waitForTimeout(700)
      await tap(page, page.locator('[data-help="loop-out-a"]'))
      await caption(page, 'The deck is looping between In and Out.')
    },
  },
  'video-loop-resize': {
    caption: 'Halve or double the active loop without leaving it.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="loops-a"] button').filter({ hasText: /^4/ }))
      await tap(page, page.locator('[data-help="loop-resize-a"]').filter({ hasText: '/2' }))
      await caption(page, 'The loop is shorter. Tap ×2 to double it again.')
      await tap(page, page.locator('[data-help="loop-resize-a"]').filter({ hasText: '×2' }))
    },
  },
  'video-reloop': {
    caption: 'Reloop jumps back into the last loop.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="loops-a"] button').filter({ hasText: /^4/ }))
      await tap(page, page.locator('[data-help="loop-exit-a"]'))
      await caption(page, 'The loop was released. Reloop returns to it.')
      await tap(page, page.locator('[data-help="reloop-a"]'))
    },
  },
  'video-loop-exit': {
    caption: 'Exit leaves the loop and lets the song continue.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="loops-a"] button').filter({ hasText: /^4/ }))
      await page.waitForTimeout(700)
      await tap(page, page.locator('[data-help="loop-exit-a"]'))
      await caption(page, 'The loop is off and the track plays forward again.')
    },
  },
  'video-stems': {
    caption: 'Mute or solo Drums, Bass, Vocals, and Inst.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="stems-a"] button').filter({ hasText: 'Vocals' }))
      await caption(page, 'The vocal is muted. Tap S to solo the drums.')
      await tap(page, page.locator('[data-help="stems-a"] .stem').filter({ hasText: 'Drums' }).getByRole('button', { name: 'S' }))
    },
  },
  'video-trim': {
    caption: 'Trim sets input gain so a quiet song and a loud song can meet.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await drag(page, page.locator('[data-help="trim-a"] .knob'), 0, -28)
      await caption(page, 'Raise or lower Trim until the deck sits at a comfortable level.')
    },
  },
  'video-eq': {
    caption: 'High, Mid, and Low EQ shape the tone of one deck.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await drag(page, page.locator('[data-help="eq-a"] .knob').first(), 0, 26)
      await caption(page, 'Cutting the highs makes room for the other track’s sparkle.')
    },
  },
  'video-eq-kill': {
    caption: 'Kill drops one EQ band completely.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="kill-a"]').first())
      await caption(page, 'The high band is killed. Tap Kill again to restore it.')
      await page.waitForTimeout(700)
      await tap(page, page.locator('[data-help="kill-a"]').first())
    },
  },
  'video-filter': {
    caption: 'Filter sweeps from low-pass to high-pass. Center is open.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await drag(page, page.locator('[data-help="filter-a"] .knob'), 0, -32)
      await caption(page, 'A filter sweep is a clean way to hide a clash while you blend.')
      await drag(page, page.locator('[data-help="filter-a"] .knob'), 0, 32)
    },
  },
  'video-channel-fader': {
    caption: 'The channel fader sets how loud this deck is in the mix.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await drag(page, page.locator('[data-help="vol-a"] .fader'), 0, 40)
      await caption(page, 'Pull the fader down to take the deck out, then bring it back.')
      await drag(page, page.locator('[data-help="vol-a"] .fader'), 0, -40)
    },
  },
  'video-channel-cue': {
    caption: 'Channel Cue sends this deck to the headphones.',
    async run(page) {
      await tap(page, page.locator('[data-help="channel-cue-a"]'))
      await caption(page, 'Cue is on for Deck A. Use it to prepare the next song privately.')
    },
  },
  'video-pad-modes': {
    caption: 'Pad modes change what the eight pads do.',
    async run(page) {
      await tap(page, page.locator('[data-help="pad-modes-a"] button').filter({ hasText: 'Loop Roll' }))
      await caption(page, 'Loop Roll, Sampler, and Jump reuse the same eight pads.')
      await tap(page, page.locator('[data-help="pad-modes-a"] button').filter({ hasText: 'Sampler' }))
      await tap(page, page.locator('[data-help="pad-modes-a"] button').filter({ hasText: 'Jump' }))
      await tap(page, page.locator('[data-help="pad-modes-a"] button').filter({ hasText: 'Hot Cue' }))
    },
  },
  'video-pads': {
    caption: 'In Hot Cue mode, tap a pad to set a cue, then tap it again to jump there.',
    async run(page) {
      await ensurePlaying(page, 'a')
      const pad = page.locator('[data-help="pads-a"] .pad').first()
      await tap(page, pad)
      await page.waitForTimeout(500)
      await caption(page, 'The pad stored a hot cue. Tap it again to jump back.')
      await tap(page, pad)
    },
  },
  'video-pitch-range': {
    caption: 'Pro mode lets you choose how far the pitch fader can travel.',
    async run(page) {
      await pro(page)
      await tap(page, page.locator('[data-help="pitch-range-a"] button').filter({ hasText: '±16' }))
      await caption(page, '±8 is the everyday range. Wider ranges are for special effects.')
      await tap(page, page.locator('[data-help="pitch-range-a"] button').filter({ hasText: '±8' }))
    },
  },
  'video-key-lock': {
    caption: 'Key Lock keeps the song’s key while you change tempo.',
    async run(page) {
      await pro(page)
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="key-lock-a"]'))
      await drag(page, page.getByTestId('pitch-a'), 0, -24)
      await caption(page, 'The tempo moved, and Key Lock holds the original key.')
    },
  },
  'video-slip': {
    caption: 'Slip keeps the song running underneath a scratch or loop.',
    async run(page) {
      await pro(page)
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="slip-a"]'))
      await caption(page, 'Slip is on. Scratch, and the playhead returns to where the song would have been.')
      const jog = page.getByTestId('jog-a')
      const box = await point(page, jog)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 36, box.y + box.height / 2, { steps: 8 })
      await page.mouse.up()
    },
  },
  'video-brake': {
    caption: 'Brake slows the platter to a stop, like a turntable power-down.',
    async run(page) {
      await pro(page)
      await ensurePlaying(page, 'a')
      await tap(page, page.locator('[data-help="brake-a"]'))
      await caption(page, 'The deck is braking. Play starts it again.')
      await page.waitForTimeout(900)
    },
  },
  'video-harmonic-match': {
    caption: 'The harmonic banner compares both keys and shows who is late.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await ensurePlaying(page, 'b')
      await point(page, page.getByTestId('coach'))
      await caption(page, 'If the keys clash, ride the filter or pick a Camelot neighbor.')
      await page.waitForTimeout(800)
    },
  },
  'video-waveforms': {
    caption: 'Waveforms show beats, cues, and where each song is.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await ensurePlaying(page, 'b')
      await point(page, page.getByTestId('waveforms'))
      await caption(page, 'Line the peaks up. The moving playhead shows what the room is hearing.')
      await page.waitForTimeout(1000)
    },
  },
  'video-waveform-zoom': {
    caption: 'Zoom changes how many beats the scrolling waveform shows.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await tap(page, page.getByRole('button', { name: 'Zoom in' }))
      await caption(page, 'Zoom in to see individual beats. Zoom out to see the phrase.')
      await tap(page, page.getByRole('button', { name: 'Zoom out' }))
    },
  },
  'video-crossfader': {
    caption: 'The crossfader blends Deck A and Deck B.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await ensurePlaying(page, 'b')
      await drag(page, page.getByTestId('crossfader'), 90, 0)
      await caption(page, 'Move toward the song you want in front. Center plays both.')
      await drag(page, page.getByTestId('crossfader'), -90, 0)
    },
  },
  'video-curves': {
    caption: 'Smooth, Power, and Cut change how quickly a deck disappears.',
    async run(page) {
      await tap(page, page.locator('[data-help="curves"] button').filter({ hasText: 'Power' }))
      await caption(page, 'Power holds a deck louder. Cut drops it quickly. Smooth is the gentle blend.')
      await tap(page, page.locator('[data-help="curves"] button').filter({ hasText: 'Cut' }))
      await tap(page, page.locator('[data-help="curves"] button').filter({ hasText: 'Smooth' }))
    },
  },
  'video-reverse': {
    caption: 'Reverse swaps which side of the crossfader belongs to each deck.',
    async run(page) {
      await tap(page, page.locator('[data-help="reverse"]'))
      await caption(page, 'The A and B labels swapped sides. Tap Reverse again to restore them.')
      await page.waitForTimeout(600)
      await tap(page, page.locator('[data-help="reverse"]'))
    },
  },
  'video-fx-1': {
    caption: 'FX 1 can echo, filter, or crush Deck A, Deck B, or the master.',
    async run(page) {
      await ensurePlaying(page, 'a')
      const fx = page.locator('[data-help="fx-1"]')
      await tap(page, fx.getByRole('button', { name: 'A', exact: true }))
      await tap(page, fx.getByRole('button', { name: 'Echo' }))
      await drag(page, fx.locator('.knob'), 0, -22)
      await tap(page, fx.getByRole('button', { name: 'Off' }))
      await caption(page, 'FX 1 is on for Deck A. Tap Off before the effect wears out its welcome.')
      await page.waitForTimeout(700)
      await tap(page, fx.getByRole('button', { name: 'On' }))
    },
  },
  'video-fx-2': {
    caption: 'FX 2 is a second effects unit, so one deck can echo while the other is filtered.',
    async run(page) {
      await ensurePlaying(page, 'b')
      const fx = page.locator('[data-help="fx-2"]')
      await tap(page, fx.getByRole('button', { name: 'B', exact: true }))
      await tap(page, fx.getByRole('button', { name: 'Sweep' }))
      await tap(page, fx.getByRole('button', { name: 'Off' }))
      await caption(page, 'FX 2 is sweeping Deck B. Leave FX 1 free for the other deck.')
      await page.waitForTimeout(600)
      await tap(page, fx.getByRole('button', { name: 'On' }))
    },
  },
  'video-cue-pfl': {
    caption: 'Cue / PFL chooses which decks you hear in the headphones.',
    async run(page) {
      const box = page.locator('[data-help="cue-pfl"]')
      await tap(page, box.getByRole('button', { name: 'Deck A' }))
      await caption(page, 'Deck A is cued. Add Deck B if you want both in the headphones.')
      await tap(page, box.getByRole('button', { name: 'Deck B' }))
    },
  },
  'video-cue-mix': {
    caption: 'Cue Mix blends headphone cue with the master.',
    async run(page) {
      await tap(page, page.locator('[data-help="channel-cue-a"]'))
      await drag(page, page.locator('[data-help="cue-mix"] .knob'), 0, -26)
      await caption(page, 'Turn toward Cue to hear the preview. Turn toward Master to hear the room.')
    },
  },
  'video-cue-level': {
    caption: 'Cue Level sets how loud the headphone preview is.',
    async run(page) {
      await drag(page, page.locator('[data-help="cue-level"] .knob'), 0, -24)
      await caption(page, 'Raise Cue Level until the preview is clear without covering the master.')
    },
  },
  'video-master': {
    caption: 'Master sets the overall output level.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await drag(page, page.getByTestId('master-fader'), 0, 28)
      await caption(page, 'Set Master so the mix is strong and the meters are not pinned.')
      await drag(page, page.getByTestId('master-fader'), 0, -20)
    },
  },
  'video-automix': {
    caption: 'Auto Mix performs a timed blend while you listen and learn the shape.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await ensurePlaying(page, 'b')
      await tap(page, page.getByTestId('automix'))
      await caption(page, 'Auto Mix is moving the crossfader. Cancel stops it.')
      await page.waitForTimeout(1400)
      await tap(page, page.getByTestId('automix'))
    },
  },
  'video-library-search': {
    caption: 'Search and the Demos chip narrow the song list.',
    async run(page) {
      await openLibrary(page)
      await point(page, page.locator('[data-help="library-search"]'))
      await page.locator('[data-help="library-search"]').fill('neon')
      await caption(page, 'Search finds a title, artist, album, or key.')
      await tap(page, page.getByTestId('filter-demos'))
    },
  },
  'video-onedrive': {
    caption: 'OneDrive Music can sign in, link a synced folder, or import from Files.',
    async run(page) {
      await tap(page, page.getByTestId('library'))
      await page.getByTestId('library-panel').waitFor()
      await tap(page, page.getByTestId('onedrive-tab'))
      await page.getByTestId('onedrive-panel').waitFor()
      await point(page, page.getByTestId('onedrive-cloud'))
      await caption(page, 'Cloud sign-in uses the Music folder. iPad Files import works without that setup.')
    },
  },
  'video-import': {
    caption: 'Import files or a folder to add songs from this device.',
    async run(page) {
      await openLibrary(page)
      await point(page, page.getByText('Import files', { exact: true }))
      await caption(page, 'On iPad, the Files picker can reach On My iPad, iCloud Drive, and OneDrive.')
      await point(page, page.getByText('Import folder', { exact: true }))
    },
  },
  'video-output-mode': {
    caption: 'Standard, split-cue, and multi-output decide how the mix reaches the speakers.',
    async run(page) {
      await openRouting(page)
      await tap(page, page.getByRole('button', { name: 'Multi-output' }))
      await caption(page, 'Multi-output can assign devices on desktop. iPad usually stays on Standard or Split-cue.')
      await tap(page, page.getByRole('button', { name: 'Standard stereo' }))
    },
  },
  'video-split-cue': {
    caption: 'DJ split-cue puts the master on one side and the headphone preview on the other.',
    async run(page) {
      await openRouting(page)
      await tap(page, page.getByRole('button', { name: 'DJ split-cue' }))
      await tap(page, page.getByTestId('routing-panel').getByRole('button', { name: 'Close' }))
      await tap(page, page.locator('[data-help="channel-cue-b"]'))
      await caption(page, 'Cue Deck B, then use Cue Mix to balance what you hear.')
      await drag(page, page.locator('[data-help="cue-mix"] .knob'), 0, -20)
    },
  },
  'video-vault': {
    caption: 'Finished recordings land in the vault on this device.',
    async run(page) {
      await ensurePlaying(page, 'a')
      await openRecord(page)
      await tap(page, page.getByTestId('rec-toggle'))
      await page.waitForTimeout(1200)
      await tap(page, page.getByTestId('rec-toggle'))
      await caption(page, 'Play, rename, download, or share the take from the vault.')
      await point(page, page.locator('.vault').first())
    },
  },
  'video-shortcuts': {
    caption: 'Desktop shortcuts play, cue, sync, and move the crossfader.',
    async run(page) {
      await tap(page, page.getByTestId('guide'))
      await tap(page, page.getByTestId('guide-keys'))
      await caption(page, 'Deck A uses Q, W, and E. Deck B uses P, O, and I.')
      await page.waitForTimeout(700)
      await page.keyboard.press('Escape')
      await page.keyboard.press('q')
      await point(page, page.getByTestId('play-a'))
    },
  },
  'video-mouse-wheel': {
    caption: 'Scroll the mouse wheel over a fader for a tiny correction.',
    async run(page) {
      await ensurePlaying(page, 'a')
      const fader = page.getByTestId('pitch-a')
      await point(page, fader)
      await page.mouse.wheel(0, -80)
      await page.waitForTimeout(250)
      await page.mouse.wheel(0, -80)
      await caption(page, 'The wheel nudges pitch. Double-click the fader to reset it.')
      await fader.dblclick()
    },
  },
}

async function capture(page, topicId, demo) {
  await reset(page)
  await installOverlay(page)
  await caption(page, demo.caption)
  const frameDir = join('/tmp', `deckcraft-frames-${topicId}`)
  rmSync(frameDir, { recursive: true, force: true })
  mkdirSync(frameDir, { recursive: true })
  let index = 0
  let capturing = true
  const pump = (async () => {
    while (capturing) {
      const file = join(frameDir, `frame-${String(index).padStart(4, '0')}.jpg`)
      await page.screenshot({ path: file, type: 'jpeg', quality: 70 })
      index += 1
    }
  })()
  const started = Date.now()
  try {
    await demo.run(page)
    const elapsed = Date.now() - started
    if (elapsed < 8000) await page.waitForTimeout(8000 - elapsed)
  } catch (error) {
    capturing = false
    await pump.catch(() => undefined)
    throw new Error(`${topicId}: ${error instanceof Error ? error.message : error}`)
  }
  capturing = false
  await pump
  const seconds = Math.max(1, (Date.now() - started) / 1000)
  const fps = Math.max(6, index / seconds)
  const mp4 = join(OUT, `${topicId}.mp4`)
  await run('ffmpeg', [
    '-y', '-framerate', fps.toFixed(3), '-i', join(frameDir, 'frame-%04d.jpg'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-vf', 'scale=960:-2',
    '-crf', '28', '-preset', 'veryfast', '-an', mp4,
  ])
  rmSync(frameDir, { recursive: true, force: true })
  const size = statSync(mp4).size
  console.log(`${topicId} ${Math.round(size / 1024)}KB ${index} frames ${seconds.toFixed(1)}s`)
  return size
}

const missing = TOPIC_IDS.filter((id) => !DEMOS[id])
if (missing.length) {
  console.error(`No demo script for: ${missing.join(', ')}`)
  process.exit(1)
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'],
})
const page = await browser.newPage({ viewport: { width: 1366, height: 1024 } })
try {
  await boot(page)
  const topics = TOPIC_IDS.filter((id) => ONLY.size === 0 || ONLY.has(id)).filter((id) => {
    if (process.env.RECORD_MISSING !== '1') return true
    try { return statSync(join(OUT, `${id}.mp4`)).size < 1000 } catch { return true }
  })
  const sizes = []
  for (const topicId of topics) {
    sizes.push(await capture(page, topicId, DEMOS[topicId]))
  }
  const recorded = TOPIC_IDS.filter((id) => {
    try { return statSync(join(OUT, `${id}.mp4`)).size > 1000 } catch { return false }
  })
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify(recorded, null, 2)}\n`)
  const total = recorded.reduce((sum, id) => sum + statSync(join(OUT, `${id}.mp4`)).size, 0)
  console.log(`recorded ${recorded.length}/${TOPIC_IDS.length} clips, ${(total / 1024 / 1024).toFixed(1)} MB`)
  const expected = ONLY.size ? topics.length : TOPIC_IDS.length
  const have = ONLY.size ? topics.filter((id) => recorded.includes(id)).length : recorded.length
  if (have !== expected) process.exitCode = 1
} finally {
  await browser.close()
}
