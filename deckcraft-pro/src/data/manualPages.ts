export type ManualSection = {
  id: string
  title: string
  group: string
}

export type PlaybookRecipe = {
  title: string
  goal: string
  steps: string[]
  tip: string
}

export const MANUAL_SECTIONS: ManualSection[] = [
  { id: 'quick-start', title: 'Quick-Start — Your First 5 Minutes', group: 'Start here' },
  { id: 'playbook', title: 'Rookie-to-Pro Mixing Playbook & Club Tips', group: 'Start here' },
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
  'quick-start': 'You do not need club jargon to start. Power on, load two demo songs, and make one slow blend. Each control below explains what it does in plain English, the exact taps, a club tip, and the mistake to avoid. After this page, open the Rookie-to-Pro Mixing Playbook and try the first recipe.',
  playbook: 'These six recipes use the real DeckCraft Pro buttons. Do them in order. Each one is short enough to try immediately, and each one names the safety habit a club DJ uses so a stray tap cannot ruin the song.',
  diagrams: 'These pictures are the DeckCraft Pro console with two demo tracks loaded. Tap a numbered pin, or a row in the key, to jump to that control’s how-to. Deck B mirrors Deck A. Controls added after these pictures — Needle Lock, the phase meter, the Beat Light, Phase (Phase Sync), Thru, Sound Color FX, the X-PAD, Settings, and the library tabs — are in the control index and on their own manual pages. Search for the button name if a pin is not on the picture.',
  turntables: 'The platter is a record you can touch. The middle scratches a local song. On a YouTube Stream, hold the middle to pause the video and drag to move the timeline, then release to continue. The outer rim nudges a late beat back into place. Scratching is optional on night one. In Pro, Rev plays backward, and Slip Reverse returns after 8 beats. Reverse on a YouTube Stream needs a linked local file.',
  transport: 'Cue, Play, and Clone start a song, pause it, and copy it to the other deck. The red Beat Light above Cue and Play flashes on every beat while that deck is playing, and it stays dark red when the deck is paused or empty. Dual YT in the top bar chooses whether Play on one YouTube deck can leave the other YouTube deck running. Tap the clock to see remaining time. Under 30 seconds it turns amber. Under 15 seconds it blinks red. Brake is an ending move. Load the next song before the clock warns you.',
  'pitch-sync': 'Beatmatching means both songs play at the same tempo and the kicks land together. Tempo is the BPM, beats per minute. The Sync button beside Tap matches tempo. The Phase button beside the red Beat Light, also called Phase Sync, only nudges this deck forward or back so the beats line up, and it leaves the pitch and speed alone. The pitch fader snaps to 0% in the middle, and tapping the pitch readout jumps back to original speed. Key Lock, also called Master Tempo, keeps the musical pitch steady while the tempo changes. The phase meter and the Beat Lights show whether the beats line up. Make Master chooses which deck leads.',
  waveforms: 'The waveforms show where the beats are. Needle Lock starts on, so a tap on a playing waveform cannot skip the song. Pause, or hold Shift, when you really need to jump. The phase meter under the waveforms shows whether the beats line up. The Camelot key is a DJ code for songs that usually sound friendly together.',
  loops: 'A loop holds a piece of the song so you have time to prepare the next move. Quantize snaps loops and jumps to the beat. Beat Jump hops by whole beats, and while a loop is on the row shows Move and shifts the loop. Pro adds 3/4, 3/2, and 3-beat loops, retrigger by long-pressing Reloop, and fine-adjust by long-pressing In or Out and dragging the waveform.',
  stems: 'Stems split a song into drums, bass, vocals, and instruments, so you can mute a vocal or hold the drums while the next track arrives. A YouTube Stream cannot split stems until you link a local file.',
  pads: 'The eight pads change job when you change mode. Hot Cue is the first mode worth learning. Sampler S plays a sample once. Sampler C loops it until you tap the pad again. Hold an empty pad to capture the current loop, hold a filled pad to clear it, and use Edit to rename or Restore Default. In Pro, Release pads brake, spin, echo out, build, mute, or duck while held, then the song comes back. Gate Cue plays a hot cue only while the pad is held.',
  channel: 'Trim, the 3-band EQ, Filter, and the channel fader shape one deck before it reaches the crossfader and the master. A bass swap trades the bass from one song to the other so two basslines never play at full strength together. When a Sound Color FX is selected in Pro, the Filter knob becomes the Color knob, and 12 o’clock is the neutral sound.',
  crossfader: 'The crossfader blends Deck A and Deck B. Smooth, Power, and Cut change how quickly a deck disappears. Thru ignores the crossfader so both decks stay audible and you mix with the channel faders. Auto Mix can perform a timed blend while you listen and learn the shape.',
  fx: 'Effects are seasoning. Sound Color FX — Space, Dub Echo, Sweep, Noise, Crush, and Filter — use each deck’s Color knob and the shared Param knob. Beat FX include Echo, Reverb, Flanger, Phaser, Crush, Sweep, and, in Pro, Delay, Ping Pong, Spiral, Trans, Pitch, Roll, Slip Roll, Vinyl Brake, and Helix. Hold the X-PAD to turn the effect on, slide to change the beat timing, and release to stop.',
  library: 'The library holds demo songs, files from this device, OneDrive Music, Google Drive streaming from Jukebox Music, the 14,093-song YouTube Songs catalog, Playlists, Up Next, and History. An empty deck opens the library when you tap the platter or the empty waveform. Touch Preview auditions a library song in the headphones. Matching Track finds songs that fit the deck you choose. Playlist Bank pins up to six crates. Auto Cue starts a local song at the first sound. Load Lock asks before replacing a deck that is playing. A linked local file uses the full deck. Google Drive keeps a pasted API key or client ID on this device and this website address. A YouTube Stream uses the official player for play, cue, loop, speed, platter scrub, and crossfade. Dual YT in the top bar chooses whether two YouTube decks can play together. It starts on for a desktop and off for an iPad or phone, and the choice is saved on that device. When Dual YT is off, starting a YouTube deck pauses the other YouTube deck, while a local or Google Drive song can still play beside it.',
  routing: 'Routing decides what the speakers and headphones hear. Cue, or PFL, is the private headphone preview. Split-cue puts that preview in one ear and the master mix in the other. Record saves the master mix on this device.',
  shortcuts: 'A desktop keyboard and mouse wheel can run the same controls as touch. Hotkeys stay out of the way while you type in a search box. Alt+L toggles Needle Lock. Shift+R reverses Deck A.',
  'video-tutorials': 'Watch a feature, then try the same taps on the console. Each clip uses the DeckCraft Pro controls, with a caption for the move.',
  drills: 'Do these five drills in order. Each one uses only the controls named in the steps. Stop when the drill feels calm, then try the playbook recipes.',
}

export const QUICK_START_STEPS = [
  'Tap Power on. The first start builds six demo songs in this browser.',
  'Open Settings and leave Needle Lock, Auto Cue, Load Lock, and remaining time on.',
  'Tap Library, then load one demo onto Deck A and a different demo onto Deck B. Or open Guide and tap Load a starter pair. An empty deck also opens the library if you tap its platter center.',
  'Stay in Guided mode. Read the Harmonic Match banner.',
  'Press Play on Deck A. Press Sync on Deck B, then Play on Deck B.',
  'Watch the phase meter. If one deck is late, nudge that platter’s outer rim until the kicks agree.',
  'Move the crossfader slowly from the center toward Deck B across about 16 beats. You just made your first blend.',
  'When you want the extra Pro switches, tap Pro. You can return to Guided at any time.',
]

export const PLAYBOOK_RECIPES: PlaybookRecipe[] = [
  {
    title: '1. Your First Clean Transition (in 60 Seconds)',
    goal: 'Blend Deck A into Deck B with Auto Cue, Sync, the phase meter, and a smooth bass swap.',
    steps: [
      'Open Settings. Leave Auto Cue at the first sound, Load Lock, Needle Lock, and remaining time on.',
      'Load a demo on Deck A and a different demo on Deck B. Auto Cue parks each local song at its first sound.',
      'Press Play on Deck A. Tap Make Master if Deck A is not already the Master.',
      'Tap Sync on Deck B, then press Play on Deck B. Watch the phase meter. If Deck B’s marks drift, nudge Deck B’s platter rim.',
      'Tap Kill under Low on Deck B, then raise Deck B’s Vol fader, or move the crossfader toward Deck B.',
      'On a downbeat, release Deck B’s Low Kill and tap Kill under Low on Deck A. After a few beats, lower Deck A’s Vol or finish the crossfader move.',
    ],
    tip: 'Two full basslines at once sound muddy. The bass swap is the clean handoff.',
  },
  {
    title: '2. Escaping Any BPM Jump Cleanly',
    goal: 'Leave a song when the next song’s tempo is too far away to blend.',
    steps: [
      'Cue the next song on the quiet deck, but do not try to Sync a huge BPM jump.',
      'Tap Pro, then tap Release above the outgoing deck’s pads.',
      'Hold Echo Out, or hold Brake, on the outgoing deck.',
      'While you hold the pad, press Play on the new song and raise its Vol fader.',
      'Release the pad. The old song returns only if you let go before the new song has taken over, so lower the old Vol fader before you release if the new song should own the room.',
    ],
    tip: 'Echo Out leaves a tail. Brake winds the old song down. Either one covers a tempo jump that a crossfade cannot hide.',
  },
  {
    title: '3. Building Energy Before a Drop',
    goal: 'Raise tension, then land the drop cleanly.',
    steps: [
      'Tap Pro. Tap Sweep or Noise in the Sound Color FX row.',
      'Turn the playing deck’s Color knob slowly away from 12 o’clock as the phrase builds.',
      'Or start an 8-beat loop and tap /2, then /2 again, so the loop gets shorter.',
      'For a Beat FX hit, open More, choose Roll or Echo, hold the X-PAD, and slide to a shorter beat time.',
      'On the drop, release the X-PAD, tap Exit if a loop is running, and return the Color knob to 12 o’clock.',
    ],
    tip: 'The build works because it ends. Bring the Color knob back to center so the drop plays clean.',
  },
  {
    title: '4. Cueing the Next Track Like a Club Pro',
    goal: 'Choose and preview the next song without the room hearing the search.',
    steps: [
      'Open Library and tap Match Deck A or Match Deck B for the song that is playing.',
      'Tap the mini waveform on a row. That Touch Preview plays in the headphones, not the master.',
      'Turn the Cue Mix knob toward Cue so you can hear the preview.',
      'Tap Up Next on songs you might play, then open the Up Next tab.',
      'Load the chosen song onto the quiet deck. Use Routing and DJ split-cue if you want the preview in one ear and the master in the other.',
    ],
    tip: 'Matching Track narrows the list. Your headphones make the final choice.',
  },
  {
    title: '5. Capturing and Layering Your Own Loop Samples',
    goal: 'Save a loop from the deck and fire it from a sampler pad.',
    steps: [
      'Play a song, including a YouTube Stream, and tap the 4-beat loop, or set In and Out yourself.',
      'Tap Sampler. Tap Capture Loop, then tap an empty pad. You can also hold the empty pad to store the loop. A YouTube pad keeps that video slice.',
      'Tap Sampler again so the badge shows C if the sample should keep looping. Leave S if it should play once.',
      'Tap the pad to start it. In Sampler C, tap the pad again to stop it.',
      'Tap Edit, then the pad, to Rename it or Restore Default. Hold a filled pad to clear it.',
    ],
    tip: 'A Sampler C loop can hold the groove while you load the next song on the other deck.',
  },
  {
    title: '6. Live-Set Safety Checklist',
    goal: 'Set the console so a stray tap cannot skip, replace, or silence the song.',
    steps: [
      'Needle Lock on. The button by the zoom controls should read Needle Lock. Pause, or hold Shift, only when you mean to jump.',
      'Load Lock on, in Settings. A playing deck asks you to tap again before it replaces the song.',
      'Auto Cue on, so a local song starts at the first sound.',
      'Tap the deck clock until it shows remaining time. Amber means under 30 seconds. Blinking red means under 15.',
      'If you mix with the channel faders, tap Thru so a bumped crossfader cannot cut a deck.',
      'Return Filter and Color knobs to 12 o’clock, and turn FX Off, before the next song needs its full sound.',
    ],
    tip: 'Check this list before the first record. The defaults already favor a safe set. Leave them that way.',
  },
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
      'Watch the BPM readouts and the phase meter. The beats should line up.',
      'If the kicks still flam, nudge Deck B’s platter rim. Do not move the pitch fader yet.',
    ],
  },
  {
    title: 'Drill 3 — First crossfade',
    steps: [
      'With both decks playing in time, leave both channel faders up.',
      'Start with the crossfader in the center, and leave the curve on Smooth.',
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
