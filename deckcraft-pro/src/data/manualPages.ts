export type ManualSection = {
  id: string
  title: string
  group: string
}

export const MANUAL_SECTIONS: ManualSection[] = [
  { id: 'quick-start', title: 'Quick-Start — Your First 5 Minutes', group: 'Start here' },
  { id: 'diagrams', title: 'Interactive Console Diagrams', group: 'Start here' },
  { id: 'turntables', title: 'Turntables & Scratching', group: 'How to use' },
  { id: 'transport', title: 'Transport & Instant Doubles', group: 'How to use' },
  { id: 'pitch-sync', title: 'Pitch, Sync & Beatmatching', group: 'How to use' },
  { id: 'waveforms', title: 'Waveforms & Camelot Mixing', group: 'How to use' },
  { id: 'loops', title: 'Auto-Loops & Beat Jump', group: 'How to use' },
  { id: 'stems', title: '4-Stem Isolation', group: 'How to use' },
  { id: 'pads', title: '8 Performance Pads', group: 'How to use' },
  { id: 'channel', title: 'Channel Strip, EQ & Filter', group: 'How to use' },
  { id: 'crossfader', title: 'Crossfader Curves & Auto Mix', group: 'How to use' },
  { id: 'fx', title: 'Dual FX Units', group: 'How to use' },
  { id: 'library', title: 'Song Library, YouTube Songs & Playlists', group: 'How to use' },
  { id: 'routing', title: 'Routing, Split-Cue & Recording', group: 'How to use' },
  { id: 'shortcuts', title: 'Keyboard Shortcuts & Mouse Wheel', group: 'How to use' },
  { id: 'video-tutorials', title: 'Video Tutorials', group: 'Watch' },
  { id: 'drills', title: '5 Beginner Training Drills', group: 'Practice' },
]

export const SECTION_INTROS: Record<string, string> = {
  'quick-start': 'You do not need to know a club mixer to start. Power on, load two demo songs, and make one slow blend. Everything else in this manual is a closer look at those same moves.',
  diagrams: 'These pictures are the real DeckCraft Pro console, captured with two demo tracks loaded. Tap a numbered pin, or a row in the key, to jump to that control’s how-to. Deck B mirrors Deck A.',
  turntables: 'The platter is a record you can touch. Scratching is optional. The outer rim is the everyday tool for lining beats up.',
  transport: 'Cue, Play, and Clone are how a song starts, pauses, and gets copied to the other deck without losing its place. Tap the clock to see remaining time. It turns amber under 30 seconds and blinks red under 15.',
  'pitch-sync': 'Beatmatching means both songs play at the same tempo and the kicks land together. Sync gets you close. The pitch fader and a small nudge finish the job. The phase meter shows the gap, and Make Master chooses which deck leads.',
  waveforms: 'The waveforms show where the beats are. Needle Lock keeps a playing song from jumping when you tap the waveform. The phase meter under the waveforms shows whether the beats line up. The Camelot key tells you whether two songs are likely to sound friendly together.',
  loops: 'A loop holds a piece of the song so you have time to prepare the next move. Beat Jump hops by whole beats, and while a loop is on it moves the loop. Pro adds 3/4, 3/2, and 3-beat loops, retrigger, and fine-adjust.',
  stems: 'Stems split a song into drums, bass, vocals, and everything else, so you can mute a vocal or hold the drums while the next track arrives.',
  pads: 'The eight pads change job when you change mode. Hot cues are the first mode worth learning. In Pro, Release pads brake, spin, echo, build, mute, or duck while held, then the song comes back. Gate Cue plays a hot cue only while the pad is held.',
  channel: 'Trim, EQ, filter, and the channel fader shape one deck before it reaches the crossfader and the master. When a Color FX is selected in Pro, the Filter knob becomes the Color knob.',
  crossfader: 'The crossfader is the blend. Thru leaves both decks audible so a bump cannot cut a song. Auto Mix can perform a timed version of that blend while you listen and learn the shape.',
  fx: 'Effects are seasoning. Use a little, then turn them off. Pro adds Sound Color FX with a Param knob, more Beat FX, and an X-PAD you hold and slide.',
  library: 'The library holds demo songs, files from this device, OneDrive, Google Drive Music for DJ, the 14,093 YouTube Songs catalog, and saved playlists. Playlist Bank pins favorites. Up Next and History track what to play and what already played. Touch Preview auditions a library song in the headphones. Auto Cue and Load Lock live in Settings. A linked local file uses the full deck. A YouTube Stream uses the official player for play, cue, loop, speed, and crossfade.',
  routing: 'Routing decides what the speakers and headphones hear. Record saves the master mix on this device.',
  shortcuts: 'A desktop keyboard and mouse wheel can run the same controls as touch. Hotkeys stay out of the way while you type in a search box.',
  'video-tutorials': 'Watch every feature in order. Each clip is the real DeckCraft Pro console, with a ring showing where to tap and a caption for the move.',
  drills: 'Do these five drills in order. Each one uses only the controls named in the steps. Stop when the drill feels calm, then move on.',
}

export const QUICK_START_STEPS = [
  'Tap Power on. The first start builds six demo songs in this browser.',
  'Tap Library, then load one demo onto Deck A and a different demo onto Deck B. Or open Guide and tap Load a starter pair.',
  'Stay in Guided mode. Read the Harmonic Match banner.',
  'Press Play on Deck A. Press Sync on Deck B, then Play on Deck B.',
  'If the banner says a deck is late, nudge that platter’s outer rim until the kicks agree.',
  'Move the crossfader slowly from the center toward Deck B across about 16 beats. You just made your first blend.',
  'When you want the extra Pro switches, tap Pro. You can return to Guided at any time.',
]

export const TRAINING_DRILLS = [
  {
    title: 'Drill 1 — Start and stop cleanly',
    steps: [
      'Load Midnight Pulse on Deck A.',
      'Press Play, count four beats, then Pause.',
      'Hold Cue and listen. Release Cue. The playhead should return to the start point.',
      'Repeat until Play and Pause feel ordinary.',
    ],
  },
  {
    title: 'Drill 2 — Match two tempos',
    steps: [
      'Load one demo on Deck A and another on Deck B.',
      'Play Deck A. Press Sync on Deck B, then Play on Deck B.',
      'Watch the BPM readouts. They should match.',
      'If the kicks still flam, nudge Deck B’s platter rim. Do not move the pitch fader yet.',
    ],
  },
  {
    title: 'Drill 3 — First crossfade',
    steps: [
      'With both decks playing in time, leave both channel faders up.',
      'Start with the crossfader in the center.',
      'Move it slowly toward Deck B over 16 beats.',
      'Move it back to Deck A. Keep the master meters out of the red.',
    ],
  },
  {
    title: 'Drill 4 — Bass swap',
    steps: [
      'Play both synced decks with the crossfader centered.',
      'Tap Kill under Low on Deck B.',
      'When the phrase changes, restore Deck B’s Low and Kill Low on Deck A.',
      'After four beats, restore Deck A. You have swapped the bass without a sudden jump.',
    ],
  },
  {
    title: 'Drill 5 — Hold a loop and prepare the next song',
    steps: [
      'Play Deck A and tap the 4-beat loop.',
      'While it repeats, load a new demo on Deck B and press Sync.',
      'Exit the loop on a downbeat, start Deck B, and crossfade.',
      'Record the drill if you want to hear it back.',
    ],
  },
]
