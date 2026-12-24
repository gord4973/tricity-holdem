import { formatLoopRange, musicalTargetBpm } from './camelot'
import { FallbackVoice } from './fallback-deck'
import { FXUnit } from './fx'
import { renderFactorySamples } from './samples'
import { ColorFx } from './colorfx'
import { ColorFilter, Isolator, StemSplitter } from './stems'
import { notePlayed, trackKey } from '../lib/crate'
import { readSettings } from '../lib/settings'
import { readDualYoutubePlay, saveDualYoutubePlay } from '../lib/dualYoutube'
import type {
  AutomixStyle,
  BusSource,
  ColorFxId,
  CrossCurve,
  CueSlots,
  DeckId,
  EqBand,
  FxAssign,
  FxType,
  ReleaseKind,
  OutputMode,
  PitchRange,
  StemId,
  Waveform,
} from './types'
import { emptyCues, EQ_BANDS, STEM_IDS } from './types'
import { encodeWavFromInt16, sliceAudioBuffer } from './wav'
import {
  onYoutubeTick,
  onYoutubeReady,
  onYoutubePaused,
  onYoutubeBlocked,
  onYoutubeSampleTick,
  pauseYoutubeDeck,
  playYoutubeDeck,
  setYoutubeDualPlay,
  playYoutubeSample,
  prepareYoutubeSampler,
  nearestYoutubeRate,
  rateYoutubeDeck,
  seekYoutubeDeck,
  stopYoutubeDeck,
  stopYoutubeSample,
  volumeYoutubeDeck,
  volumeYoutubeSample,
  youtubeDeckDuration,
  youtubeDeckTime,
  youtubeDeckVideoId,
  youtubeSamplePad,
} from '../lib/youtubePlayer'

const YOUTUBE_SCRUB_SEEK_MS = 90
const YOUTUBE_SECONDS_PER_TURN = 2.4

export type DeckState = {
  loaded: boolean
  trackId: string | null
  title: string
  artist: string
  album: string
  hue: number
  duration: number
  originalBpm: number
  effectiveBpm: number
  key: string
  gridOffset: number
  pitch: number
  pitchRange: PitchRange
  tempoRate: number
  playing: boolean
  keyLock: boolean
  slip: boolean
  reverse: boolean
  braking: boolean
  release: ReleaseKind | null
  loopOn: boolean
  loopStart: number
  loopEnd: number
  loopBeats: number | null
  loopIn: number | null
  loopOut: number | null
  cues: CueSlots
  mainCue: number
  stems: Record<StemId, { level: number; mute: boolean; solo: boolean }>
  trim: number
  eq: Record<EqBand, number>
  eqKill: Record<EqBand, boolean>
  filter: number
  fader: number
  cue: boolean
  synced: boolean
  waveform: Waveform | null
  playhead: number
  sliphead: number
  youtube: boolean
  videoId: string
  youtubeSongId: string
}

export type FxState = { type: FxType; mix: number; division: number; on: boolean; assign: FxAssign }

export type SamplerPadState = {
  name: string
  loaded: boolean
  loop: boolean
  custom: boolean
  playing: boolean
  looping: boolean
  bpm: number
  inSec: number | null
  outSec: number | null
  videoId: string | null
}

export type YoutubePadClip = {
  videoId: string
  inSec: number
  outSec: number
}

export type LoadInfo = {
  trackId: string
  title: string
  artist: string
  album: string
  bpm: number
  key: string
  gridOffset: number
  hue: number
  cues: CueSlots
  mainCue: number
  waveform: Waveform | null
  playhead?: number
  pitch?: number
  pitchRange?: PitchRange
  autoplay?: boolean
}

type Runtime = {
  node: AudioWorkletNode | null
  proc: ScriptProcessorNode | null
  voice: FallbackVoice | null
  stems: StemSplitter
  eq: Isolator
  filter: ColorFilter
  color: ColorFx
  trim: GainNode
  fader: GainNode
  releaseGain: GainNode
  cueSend: GainNode
  analyser: AnalyserNode
  route: GainNode
  sum: GainNode
  xf: GainNode
  buffer: AudioBuffer | null
}

const PITCH_RANGES: PitchRange[] = [8, 16, 50, 100]
const SOURCES: BusSource[] = ['master', 'A', 'B', 'cue', 'sampler']

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function emptyDeck(hue: number): DeckState {
  return {
    loaded: false,
    trackId: null,
    title: 'No track loaded',
    artist: 'DeckCraft',
    album: '',
    hue,
    duration: 0,
    originalBpm: 124,
    effectiveBpm: 124,
    key: '—',
    gridOffset: 0,
    pitch: 0,
    pitchRange: 8,
    tempoRate: 1,
    playing: false,
    keyLock: false,
    slip: false,
    reverse: false,
    braking: false,
    release: null,
    loopOn: false,
    loopStart: 0,
    loopEnd: 0,
    loopBeats: null,
    loopIn: null,
    loopOut: null,
    cues: emptyCues(),
    mainCue: 0,
    stems: {
      drums: { level: 1, mute: false, solo: false },
      bass: { level: 1, mute: false, solo: false },
      vocals: { level: 1, mute: false, solo: false },
      inst: { level: 1, mute: false, solo: false },
    },
    trim: 0.5,
    eq: { low: 0.5, mid: 0.5, high: 0.5 },
    eqKill: { low: false, mid: false, high: false },
    filter: 0.5,
    fader: 0.8,
    cue: false,
    synced: false,
    waveform: null,
    playhead: 0,
    sliphead: 0,
    youtube: false,
    videoId: '',
    youtubeSongId: '',
  }
}

function tanhCurve() {
  const curve = new Float32Array(2048)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = Math.tanh(x * 1.35) / Math.tanh(1.35)
  }
  return curve
}

function trimGain(value: number) {
  if (value <= 0.5) return value * 2
  return 1 + (value - 0.5) * 2.2
}

function faderGain(value: number) {
  return Math.pow(clamp(value, 0, 1), 1.35)
}

function quietDisconnect(node: AudioNode) {
  try {
    node.disconnect()
  } catch {
    /* node had no outputs */
  }
}

export class Engine {
  ctx: AudioContext | null = null
  powered = false
  usingWorklet = false
  sampleRate = 48000
  quantize = true
  dualYoutubePlay = readDualYoutubePlay()
  decks: Record<DeckId, DeckState> = { A: emptyDeck(188), B: emptyDeck(18) }
  crossfader = 0.5
  curve: CrossCurve = 'smooth'
  hamster = false
  master = 0.85
  cueMaster = 1
  cueVolume = 0.85
  cueSampler = false
  masterDeck: DeckId = 'A'
  needleLock = true
  autoCue = true
  loadLock = true
  colorFx: ColorFxId = 'none'
  colorParam = 0.5
  gateCue = false
  masterLocked = false
  loopAdjust: Record<DeckId, 'in' | 'out' | null> = { A: null, B: null }
  fx: [FxState, FxState] = [
    { type: 'echo', mix: 0.35, division: 0.5, on: false, assign: 'A' },
    { type: 'filter', mix: 0.45, division: 1, on: false, assign: 'B' },
  ]
  pads: SamplerPadState[] = Array.from({ length: 8 }, () => ({
    name: 'Empty',
    loaded: false,
    loop: false,
    custom: false,
    playing: false,
    looping: false,
    bpm: 0,
    inSec: null,
    outSec: null,
    videoId: null,
  }))
  outputMode: OutputMode = 'standard'
  devices: { deviceId: string; label: string }[] = []
  sinkSupported = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype
  masterDevice = ''
  cueDevice = ''
  boothDevice = ''
  masterSource: BusSource = 'master'
  cueSource: BusSource = 'cue'
  boothSource: BusSource = 'master'
  routingNote = ''
  automixing = false
  automixStyle: AutomixStyle = 'smooth'
  automixBeats = 16
  status = ''
  meters = { a: 0, b: 0, l: 0, r: 0 }
  recording = { active: false, seconds: 0, peak: 0, bytes: 0, format: 'wav' as 'wav' | 'compressed' }
  revision = 0
  onCueChange: ((deck: DeckId, trackId: string, cues: CueSlots, mainCue: number) => void) | null = null
  onRecordingReady: ((blob: Blob, mime: string, duration: number) => void) | null = null

  private listeners = new Set<() => void>()
  private runtime!: Record<DeckId, Runtime>
  private fxUnits!: [FXUnit, FXUnit]
  private masterSum!: GainNode
  private preMaster!: GainNode
  private masterFader!: GainNode
  private limiter!: WaveShaperNode
  private toDest!: GainNode
  private cueBus!: GainNode
  private samplerGain!: GainNode
  private samplerCue!: GainNode
  private previewGain!: GainNode
  private gMasterL!: GainNode
  private gMasterR!: GainNode
  private gMonoL!: GainNode
  private gMonoR!: GainNode
  private gCueL!: GainNode
  private gCueR!: GainNode
  private anL!: AnalyserNode
  private anR!: AnalyserNode
  private timeData = new Float32Array(512)
  private smooth = { a: 0, b: 0, l: 0, r: 0 }
  private scratching: Record<DeckId, boolean> = { A: false, B: false }
  private playheadStamp: Record<DeckId, number> = { A: 0, B: 0 }
  private youtubeClock: Record<DeckId, { sample: number; at: number } | null> = { A: null, B: null }
  private youtubeHold: Record<DeckId, { resume: boolean; target: number; lastSeek: number; timer: number } | null> = { A: null, B: null }
  private youtubeNudge: Record<DeckId, { amount: number; timer: number; last: number; owed: number } | null> = { A: null, B: null }
  private taps: Record<DeckId, number[]> = { A: [], B: [] }
  private heldCue: Record<DeckId, number | null> = { A: null, B: null }
  private loadArmed: Record<DeckId, number> = { A: 0, B: 0 }
  private playClock: Record<DeckId, { key: string; kind: 'youtube' | 'track'; refId: string; title: string; artist: string; bpm: number | null; started: number } | null> = { A: null, B: null }
  private releaseTimer: Record<DeckId, number> = { A: 0, B: 0 }
  private reverseTimer: Record<DeckId, number> = { A: 0, B: 0 }
  private duckTimer: Record<DeckId, number> = { A: 0, B: 0 }
  private buildTimer: Record<DeckId, number> = { A: 0, B: 0 }
  private fxHold: [boolean, boolean] = [false, false]
  private rollSnap: Record<DeckId, { on: boolean; start: number; end: number; beats: number | null } | null> = { A: null, B: null }
  private statusTimer = 0
  private automixFrame = 0
  private automixRestore: (() => void) | null = null
  private padBuffers: (AudioBuffer | null)[] = Array.from({ length: 8 }, () => null)
  private padClips: (YoutubePadClip | null)[] = Array.from({ length: 8 }, () => null)
  private padSources: AudioBufferSourceNode[][] = Array.from({ length: 8 }, () => [])
  private previewSrc: AudioBufferSourceNode | null = null
  private matrix = new Map<string, GainNode>()
  private masterEl = new Audio()
  private cueEl = new Audio()
  private boothEl = new Audio()
  private streams!: { master: MediaStreamAudioDestinationNode; cue: MediaStreamAudioDestinationNode; booth: MediaStreamAudioDestinationNode }
  private recNode: AudioWorkletNode | null = null
  private recProc: ScriptProcessorNode | null = null
  private recActive = false
  private recChunks: Int16Array[] = []
  private recSamples = 0
  private recStart = 0
  private mediaRec: MediaRecorder | null = null
  private mediaParts: Blob[] = []
  private recordStream!: MediaStreamAudioDestinationNode

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit() {
    this.revision++
    for (const listener of this.listeners) listener()
  }

  flash(text: string) {
    this.status = text
    window.clearTimeout(this.statusTimer)
    this.statusTimer = window.setTimeout(() => {
      this.status = ''
      this.emit()
    }, 2800)
    this.emit()
  }

  async unlock() {
    if (this.powered && this.ctx) {
      void this.ctx.resume()
      return
    }
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.ctx = ctx
    void ctx.resume()
    this.sampleRate = ctx.sampleRate
    const buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
    const primer = ctx.createBufferSource()
    primer.buffer = buffer
    primer.connect(ctx.destination)
    primer.start()

    let worklet = false
    try {
      const base = import.meta.env.BASE_URL || '/'
      await ctx.audioWorklet.addModule(`${base}worklets/deck-processor.js`)
      await ctx.audioWorklet.addModule(`${base}worklets/recorder-processor.js`)
      await ctx.audioWorklet.addModule(`${base}worklets/bitcrush-processor.js`)
      worklet = true
    } catch {
      worklet = false
    }
    this.usingWorklet = worklet
    this.buildGraph(ctx, worklet)
    this.loadFactorySamples()
    this.powered = true
    this.applySettings()
    this.applyCrossfader()
    this.applyOutput()
    this.emit()
  }

  private buildGraph(ctx: AudioContext, worklet: boolean) {
    this.runtime = {
      A: this.buildDeck(ctx, 'A', worklet),
      B: this.buildDeck(ctx, 'B', worklet),
    }
    this.fxUnits = [new FXUnit(ctx, 0, worklet), new FXUnit(ctx, 1, worklet)]
    this.masterSum = ctx.createGain()
    this.preMaster = ctx.createGain()
    this.masterFader = ctx.createGain()
    this.masterFader.gain.value = this.master
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -10
    comp.knee.value = 8
    comp.ratio.value = 3
    comp.attack.value = 0.004
    comp.release.value = 0.16
    this.limiter = ctx.createWaveShaper()
    this.limiter.curve = tanhCurve()
    this.limiter.oversample = '2x'
    this.masterSum.connect(this.preMaster)
    this.masterFader.connect(comp)
    comp.connect(this.limiter)

    this.cueBus = ctx.createGain()
    this.samplerGain = ctx.createGain()
    this.samplerGain.gain.value = 0.8
    this.previewGain = ctx.createGain()
    this.previewGain.gain.value = 0.7
    this.samplerGain.connect(this.masterSum)
    this.previewGain.connect(this.masterSum)
    this.samplerCue = ctx.createGain()
    this.samplerCue.gain.value = 0
    this.samplerGain.connect(this.samplerCue)
    this.samplerCue.connect(this.cueBus)
    this.previewGain.connect(this.cueBus)
    this.runtime.A.cueSend.connect(this.cueBus)
    this.runtime.B.cueSend.connect(this.cueBus)
    this.runtime.A.xf.connect(this.masterSum)
    this.runtime.B.xf.connect(this.masterSum)

    this.wireOutputs(ctx)
    this.wireRecorder(ctx, worklet)
    this.wireFx()
    this.applyDeckGains('A')
    this.applyDeckGains('B')
    this.bindYoutubeTicks()
  }

  private buildDeck(ctx: AudioContext, id: DeckId, worklet: boolean): Runtime {
    const stems = new StemSplitter(ctx)
    const eq = new Isolator(ctx)
    const filter = new ColorFilter(ctx)
    const color = new ColorFx(ctx)
    const trim = ctx.createGain()
    const fader = ctx.createGain()
    const releaseGain = ctx.createGain()
    const cueSend = ctx.createGain()
    cueSend.gain.value = 0
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    analyser.smoothingTimeConstant = 0.75
    const route = ctx.createGain()
    const sum = ctx.createGain()
    const xf = ctx.createGain()
    let node: AudioWorkletNode | null = null
    let proc: ScriptProcessorNode | null = null
    let voice: FallbackVoice | null = null
    if (worklet) {
      node = new AudioWorkletNode(ctx, 'deck-processor', { outputChannelCount: [2] })
      node.connect(stems.input)
      node.port.onmessage = (event) => this.onDeckMessage(id, event.data as { type: string; playhead?: number; slip?: number; playing?: boolean })
    } else {
      voice = new FallbackVoice()
      const factory = ctx as AudioContext & { createScriptProcessor(size: number, inputs: number, outputs: number): ScriptProcessorNode }
      proc = factory.createScriptProcessor(2048, 2, 2)
      proc.onaudioprocess = (event) => {
        voice?.process(event.outputBuffer.getChannelData(0), event.outputBuffer.getChannelData(1), ctx.sampleRate)
      }
      voice.onPos = (playhead, slip, playing) => this.onDeckMessage(id, { type: 'pos', playhead, slip, playing })
      voice.onStop = () => this.onDeckMessage(id, { type: 'stopped' })
      proc.connect(stems.input)
    }
    stems.output.connect(eq.input)
    eq.output.connect(filter.input)
    filter.output.connect(color.input)
    color.output.connect(trim)
    trim.connect(cueSend)
    trim.connect(fader)
    fader.connect(releaseGain)
    releaseGain.connect(analyser)
    releaseGain.connect(route)
    return { node, proc, voice, stems, eq, filter, color, trim, fader, releaseGain, cueSend, analyser, route, sum, xf, buffer: null }
  }

  private onDeckMessage(id: DeckId, data: { type: string; playhead?: number; slip?: number; playing?: boolean }) {
    const deck = this.decks[id]
    if (data.type === 'pos') {
      if (data.playhead != null) {
        deck.playhead = data.playhead
        this.playheadStamp[id] = performance.now()
      }
      if (data.slip != null) deck.sliphead = data.slip
    } else if (data.type === 'stopped') {
      deck.playing = false
      deck.braking = false
      this.emit()
    }
  }

  private wireOutputs(ctx: AudioContext) {
    const split = ctx.createChannelSplitter(2)
    this.limiter.connect(split)
    const mono = ctx.createGain()
    mono.gain.value = 0.5
    split.connect(mono, 0)
    split.connect(mono, 1)
    const cueSplit = ctx.createChannelSplitter(2)
    this.cueBus.connect(cueSplit)
    const cueMono = ctx.createGain()
    cueMono.gain.value = 0.5
    cueSplit.connect(cueMono, 0)
    cueSplit.connect(cueMono, 1)
    const merger = ctx.createChannelMerger(2)
    this.gMasterL = ctx.createGain()
    this.gMasterR = ctx.createGain()
    this.gMonoL = ctx.createGain()
    this.gMonoR = ctx.createGain()
    this.gCueL = ctx.createGain()
    this.gCueR = ctx.createGain()
    split.connect(this.gMasterL, 0)
    this.gMasterL.connect(merger, 0, 0)
    split.connect(this.gMasterR, 1)
    this.gMasterR.connect(merger, 0, 1)
    mono.connect(this.gMonoL)
    this.gMonoL.connect(merger, 0, 0)
    mono.connect(this.gMonoR)
    this.gMonoR.connect(merger, 0, 1)
    cueMono.connect(this.gCueL)
    this.gCueL.connect(merger, 0, 0)
    cueMono.connect(this.gCueR)
    this.gCueR.connect(merger, 0, 1)
    this.toDest = ctx.createGain()
    merger.connect(this.toDest)
    this.toDest.connect(ctx.destination)
    this.anL = ctx.createAnalyser()
    this.anR = ctx.createAnalyser()
    this.anL.fftSize = 512
    this.anR.fftSize = 512
    split.connect(this.anL, 0)
    split.connect(this.anR, 1)

    this.streams = {
      master: ctx.createMediaStreamDestination(),
      cue: ctx.createMediaStreamDestination(),
      booth: ctx.createMediaStreamDestination(),
    }
    const sources: Record<BusSource, AudioNode> = {
      master: this.limiter,
      A: this.runtime.A.fader,
      B: this.runtime.B.fader,
      cue: this.cueBus,
      sampler: this.samplerGain,
    }
    for (const dest of ['master', 'cue', 'booth'] as const) {
      for (const source of SOURCES) {
        const gain = ctx.createGain()
        gain.gain.value = 0
        sources[source].connect(gain)
        gain.connect(this.streams[dest])
        this.matrix.set(`${dest}:${source}`, gain)
      }
    }
    this.masterEl.srcObject = this.streams.master.stream
    this.cueEl.srcObject = this.streams.cue.stream
    this.boothEl.srcObject = this.streams.booth.stream
    this.masterEl.autoplay = true
    this.cueEl.autoplay = true
    this.boothEl.autoplay = true
  }

  private wireRecorder(ctx: AudioContext, worklet: boolean) {
    this.recordStream = ctx.createMediaStreamDestination()
    this.limiter.connect(this.recordStream)
    if (worklet) {
      this.recNode = new AudioWorkletNode(ctx, 'recorder-processor')
      this.limiter.connect(this.recNode)
      this.recNode.port.onmessage = (event) => {
        const data = event.data as { type?: string; l?: Float32Array; r?: Float32Array }
        if (data?.l && data.r) this.pushPcm(data.l, data.r)
      }
      const mute = ctx.createGain()
      mute.gain.value = 0
      this.recNode.connect(mute)
      mute.connect(ctx.destination)
    } else {
      const factory = ctx as AudioContext & { createScriptProcessor(size: number, inputs: number, outputs: number): ScriptProcessorNode }
      this.recProc = factory.createScriptProcessor(2048, 2, 2)
      this.limiter.connect(this.recProc)
      const mute = ctx.createGain()
      mute.gain.value = 0
      this.recProc.connect(mute)
      mute.connect(ctx.destination)
      this.recProc.onaudioprocess = (event) => {
        if (!this.recActive) return
        this.pushPcm(event.inputBuffer.getChannelData(0), event.inputBuffer.getChannelData(1))
      }
    }
  }

  private wireFx() {
    quietDisconnect(this.runtime.A.route)
    quietDisconnect(this.runtime.B.route)
    quietDisconnect(this.runtime.A.sum)
    quietDisconnect(this.runtime.B.sum)
    quietDisconnect(this.fxUnits[0].output)
    quietDisconnect(this.fxUnits[1].output)
    quietDisconnect(this.preMaster)
    const insert = (route: GainNode, sum: GainNode, assign: FxAssign) => {
      let node: AudioNode = route
      for (const fx of this.fxUnits) {
        if (fx.on && fx.assign === assign) {
          node.connect(fx.input)
          node = fx.output
        }
      }
      node.connect(sum)
    }
    insert(this.runtime.A.route, this.runtime.A.sum, 'A')
    insert(this.runtime.B.route, this.runtime.B.sum, 'B')
    this.runtime.A.sum.connect(this.runtime.A.xf)
    this.runtime.B.sum.connect(this.runtime.B.xf)
    let node: AudioNode = this.preMaster
    for (const fx of this.fxUnits) {
      if (fx.on && fx.assign === 'master') {
        node.connect(fx.input)
        node = fx.output
      }
    }
    node.connect(this.masterFader)
  }

  private youtubeBound = false

  private bindYoutubeTicks() {
    if (this.youtubeBound) return
    this.youtubeBound = true
    onYoutubeReady((id) => {
      if (!this.decks[id].youtube) return
      rateYoutubeDeck(id, this.decks[id].tempoRate)
      this.syncYoutubeVolumes()
    })
    onYoutubePaused((id) => {
      const deck = this.decks[id]
      if (!deck.youtube || !deck.playing) return
      deck.playing = false
      this.finishPlayClock(id)
      this.emit()
    })
    setYoutubeDualPlay(this.dualYoutubePlay)
    onYoutubeBlocked((id) => {
      if (!this.dualYoutubePlay) return
      this.flash(`Deck ${id} was paused by this browser when the other YouTube player started. Desktop browsers usually keep both decks playing. Some phones and tablets allow only one video at a time.`)
    })
    onYoutubeSampleTick((padIndex, _time, _playing, ended) => {
      const pad = this.pads[padIndex]
      if (!pad || !ended) return
      pad.playing = false
      pad.looping = false
      this.emit()
    })
    void prepareYoutubeSampler().catch(() => undefined)
    onYoutubeTick((id, time, duration, playing, ended) => {
      const deck = this.decks[id]
      if (!deck.youtube) return
      if (duration) this.noteYoutubeDuration(id, duration)
      if (this.youtubeHold[id] || this.youtubeNudge[id]) return
      if (deck.loopOn && deck.loopEnd > deck.loopStart && time >= deck.loopEnd - 0.05) {
        seekYoutubeDeck(id, deck.loopStart)
        deck.playhead = deck.loopStart
        this.emit()
        return
      }
      const moved = Math.abs(deck.playhead - time) >= 0.12
      deck.playhead = time
      deck.sliphead = time
      this.playheadStamp[id] = performance.now()
      if (ended && deck.playing) {
        deck.playing = false
        this.emit()
        return
      }
      if (playing && !deck.playing) deck.playing = true
      if (moved || ended) this.emit()
    })
  }

  private syncYoutubeVolumes() {
    for (const id of ['A', 'B'] as DeckId[]) {
      if (!this.decks[id].youtube) continue
      volumeYoutubeDeck(id, this.youtubeVolume(id))
    }
    this.syncYoutubeSampleVolume()
  }

  private syncYoutubeSampleVolume() {
    if (youtubeSamplePad() < 0) return
    volumeYoutubeSample(this.youtubeSampleVolume())
  }

  private youtubeSampleVolume() {
    const sampler = this.samplerGain?.gain.value ?? 0.8
    return sampler * this.master * 100
  }

  private youtubeVolume(id: DeckId) {
    let pos = this.crossfader
    if (this.hamster) pos = 1 - pos
    let a = 1
    let b = 0
    if (this.curve === 'thru') {
      a = 1
      b = 1
    } else if (this.curve === 'smooth') {
      a = Math.cos((pos * Math.PI) / 2)
      b = Math.sin((pos * Math.PI) / 2)
    } else if (this.curve === 'power') {
      a = Math.pow(1 - pos, 1.75)
      b = Math.pow(pos, 1.75)
    } else {
      const cut = 0.045
      a = pos < 0.5 - cut ? 1 : pos > 0.5 + cut ? 0 : (0.5 + cut - pos) / (2 * cut)
      b = pos > 0.5 + cut ? 1 : pos < 0.5 - cut ? 0 : (pos - (0.5 - cut)) / (2 * cut)
    }
    const xf = id === 'A' ? a : b
    return faderGain(this.decks[id].fader) * xf * this.master * 100
  }

  private post(id: DeckId, msg: Record<string, unknown>) {
    const runtime = this.runtime?.[id]
    if (!runtime) return
    if (this.decks[id]?.youtube) return
    if (runtime.node) runtime.node.port.postMessage(msg)
    else runtime.voice?.handle(msg)
  }

  private loadFactorySamples() {
    if (!this.ctx) return
    const specs = renderFactorySamples(this.sampleRate)
    specs.forEach((spec, index) => {
      if (this.pads[index]?.custom) return
      const buffer = this.ctx!.createBuffer(2, spec.left.length, this.sampleRate)
      buffer.getChannelData(0).set(spec.left)
      buffer.getChannelData(1).set(spec.right)
      this.padBuffers[index] = buffer
      this.padClips[index] = null
      this.pads[index] = { name: spec.name, loaded: true, loop: false, custom: false, playing: false, looping: false, bpm: 0, inSec: null, outSec: null, videoId: null }
    })
  }

  loadPad(index: number, buffer: AudioBuffer, name: string, bpm: number, loop: boolean, custom: boolean, inSec: number | null = null, outSec: number | null = null) {
    this.stopPad(index)
    this.padBuffers[index] = buffer
    this.padClips[index] = null
    this.pads[index] = { name, loaded: true, loop, custom, playing: false, looping: false, bpm, inSec, outSec, videoId: null }
    this.emit()
  }

  loadYoutubePad(index: number, videoId: string, name: string, bpm: number, loop: boolean, inSec: number, outSec: number) {
    this.stopPad(index)
    this.padBuffers[index] = null
    this.padClips[index] = { videoId, inSec, outSec }
    this.pads[index] = { name, loaded: true, loop, custom: true, playing: false, looping: false, bpm, inSec, outSec, videoId }
    this.emit()
  }

  renamePad(index: number, name: string) {
    const pad = this.pads[index]
    if (!pad?.loaded) return
    pad.name = name.trim() || pad.name
    this.emit()
  }

  setPadLoop(index: number, loop: boolean) {
    const pad = this.pads[index]
    if (!pad?.loaded) return
    if (!loop && pad.playing) this.stopPad(index)
    pad.loop = loop
    this.emit()
  }

  emptyPad(index: number) {
    this.stopPad(index)
    this.padBuffers[index] = null
    this.padClips[index] = null
    this.pads[index] = { name: 'Empty', loaded: false, loop: false, custom: true, playing: false, looping: false, bpm: 0, inSec: null, outSec: null, videoId: null }
    this.emit()
  }

  clearPad(index: number) {
    this.emptyPad(index)
    this.flash(`Cleared Pad ${index + 1}`)
  }

  restorePad(index: number) {
    this.stopPad(index)
    this.padBuffers[index] = null
    this.padClips[index] = null
    this.pads[index] = { name: 'Empty', loaded: false, loop: false, custom: false, playing: false, looping: false, bpm: 0, inSec: null, outSec: null, videoId: null }
    this.loadFactorySamples()
    this.flash(`Pad ${index + 1} restored to its default sample.`)
    this.emit()
  }

  capturePad(deckId: DeckId, index: number) {
    const deck = this.decks[deckId]
    if (!deck.loaded) {
      this.flash('Load a track before capturing a loop.')
      return null
    }
    const region = this.captureRegion(deck)
    if (!region) {
      this.flash('Set IN and OUT on this deck, then tap Capture Loop.')
      return null
    }
    const name = `${deck.title} loop`
    if (deck.youtube) {
      const videoId = deck.videoId || youtubeDeckVideoId(deckId)
      if (!videoId) {
        this.flash('YouTube is still loading on this deck. Wait for the video, then store the loop.')
        return null
      }
      if (!deck.videoId) deck.videoId = videoId
      this.loadYoutubePad(index, videoId, name, deck.effectiveBpm, true, region.start, region.end)
      this.flash(`Saved loop to Pad ${index + 1} (${formatLoopRange(region.start, region.end)})`)
      return { youtube: true as const, videoId, buffer: null, name, bpm: deck.effectiveBpm, loop: true, inSec: region.start, outSec: region.end }
    }
    const buffer = this.runtime[deckId]?.buffer
    if (!this.ctx || !buffer) {
      this.flash('Load a track before capturing a loop.')
      return null
    }
    const slice = sliceAudioBuffer(this.ctx, buffer, region.start, region.end)
    this.loadPad(index, slice, name, deck.effectiveBpm, true, true, region.start, region.end)
    this.flash(`Saved loop to Pad ${index + 1} (${formatLoopRange(region.start, region.end)})`)
    return { youtube: false as const, videoId: '', buffer: slice, name, bpm: deck.effectiveBpm, loop: true, inSec: region.start, outSec: region.end }
  }

  loopRegion(id: DeckId) {
    return this.captureRegion(this.decks[id])
  }

  private captureRegion(deck: DeckState) {
    if (deck.loopIn != null && deck.loopOut != null && deck.loopOut - deck.loopIn >= 0.05) {
      return { start: deck.loopIn, end: deck.loopOut }
    }
    if (deck.loopEnd - deck.loopStart >= 0.05) {
      return { start: deck.loopStart, end: deck.loopEnd }
    }
    return null
  }

  triggerPad(index: number, loop = false) {
    const pad = this.pads[index]
    const clip = this.padClips[index]
    if (clip && pad?.loaded) {
      this.bindYoutubeTicks()
      if (pad.playing) {
        this.stopPad(index)
        this.emit()
        return
      }
      this.stopOtherYoutubePads(index)
      pad.playing = true
      pad.looping = loop
      this.emit()
      void playYoutubeSample({
        videoId: clip.videoId,
        inSec: clip.inSec,
        outSec: clip.outSec,
        loop,
        volume: this.youtubeSampleVolume(),
        padIndex: index,
      }).catch((error: unknown) => {
        pad.playing = false
        pad.looping = false
        this.flash(error instanceof Error ? error.message : 'YouTube could not play this sampler loop.')
        this.emit()
      })
      return
    }
    const buffer = this.padBuffers[index]
    if (!this.ctx || !buffer || !pad?.loaded) return
    if (pad.playing) {
      this.stopPad(index)
      this.emit()
      return
    }
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    src.loop = loop
    if (pad.bpm > 0) {
      const masterBpm = this.decks[this.masterDeck].effectiveBpm || pad.bpm
      src.playbackRate.value = masterBpm / pad.bpm
    }
    src.connect(this.samplerGain)
    src.start()
    this.padSources[index].push(src)
    pad.playing = true
    pad.looping = loop
    src.onended = () => {
      this.padSources[index] = this.padSources[index].filter((item) => item !== src)
      if (!this.padSources[index].length) {
        pad.playing = false
        pad.looping = false
        this.emit()
      }
    }
    this.emit()
  }

  private stopOtherYoutubePads(keep: number) {
    this.pads.forEach((pad, index) => {
      if (index === keep || !this.padClips[index] || !pad.playing) return
      pad.playing = false
      pad.looping = false
    })
  }

  private stopPad(index: number) {
    if (this.padClips[index] && youtubeSamplePad() === index) stopYoutubeSample()
    for (const src of this.padSources[index] || []) {
      try {
        src.stop()
      } catch {
        /* already stopped */
      }
    }
    this.padSources[index] = []
    if (this.pads[index]) {
      this.pads[index].playing = false
      this.pads[index].looping = false
    }
  }

  loadYoutubeDeck(id: DeckId, info: LoadInfo & { videoId: string; youtubeSongId: string; duration: number }) {
    const deck = this.decks[id]
    const runtime = this.runtime[id]
    if (runtime) runtime.buffer = null
    this.post(id, { type: 'playing', value: false })
    stopYoutubeDeck(id)
    this.youtubeClock[id] = null
    deck.loaded = true
    deck.youtube = true
    deck.videoId = info.videoId
    deck.youtubeSongId = info.youtubeSongId
    deck.trackId = info.trackId
    deck.title = info.title
    deck.artist = info.artist
    deck.album = info.album
    deck.hue = info.hue
    deck.duration = info.duration || 0
    deck.originalBpm = info.bpm || 120
    deck.key = info.key || '—'
    deck.gridOffset = 0
    deck.cues = info.cues.map((cue) => cue) as CueSlots
    deck.mainCue = info.mainCue || 0
    deck.waveform = null
    deck.loopOn = false
    deck.loopBeats = null
    deck.loopIn = null
    deck.loopOut = null
    deck.loopStart = 0
    deck.loopEnd = 0
    deck.playing = false
    deck.braking = false
    deck.reverse = false
    deck.release = null
    deck.synced = false
    deck.playhead = 0
    deck.sliphead = 0
    this.finishPlayClock(id)
    this.clearYoutubeGesture(id)
    this.setPitch(id, 0)
    this.bindYoutubeTicks()
    this.syncYoutubeVolumes()
    this.emit()
  }

  noteYoutubeDuration(id: DeckId, duration: number) {
    const deck = this.decks[id]
    if (!deck.youtube || !duration || Math.abs(deck.duration - duration) < 0.2) return
    deck.duration = duration
    if (deck.loopEnd > duration) {
      deck.loopEnd = duration
      if (deck.loopOut != null) deck.loopOut = duration
      if (deck.loopEnd < deck.loopStart + 0.05) deck.loopOn = false
    }
    this.emit()
  }

  /** YouTube songs often load before the player reports a duration. Zero means unknown, not the end of the track. */
  private trackEnd(id: DeckId) {
    const deck = this.decks[id]
    if (deck.duration > 0) return deck.duration
    if (!deck.youtube) return Math.max(0, deck.duration)
    const live = youtubeDeckDuration(id)
    if (live > 0) {
      this.noteYoutubeDuration(id, live)
      return this.decks[id].duration > 0 ? this.decks[id].duration : live
    }
    return Number.POSITIVE_INFINITY
  }

  private markTime(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.youtube) return deck.playhead
    const live = this.livePlayhead(id)
    if (Number.isFinite(live) && (live > 0.001 || deck.playhead <= 0.05)) return live
    return deck.playhead
  }

  loadToDeck(id: DeckId, buffer: AudioBuffer, info: LoadInfo) {
    const deck = this.decks[id]
    if (deck.youtube) {
      this.clearYoutubeGesture(id)
      stopYoutubeDeck(id)
      this.youtubeClock[id] = null
      deck.youtube = false
      deck.videoId = ''
      deck.youtubeSongId = ''
    }
    const runtime = this.runtime[id]
    runtime.buffer = buffer
    const left = buffer.getChannelData(0)
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left
    this.post(id, { type: 'buffer', left: new Float32Array(left), right: new Float32Array(right) })
    deck.loaded = true
    deck.trackId = info.trackId
    deck.title = info.title
    deck.artist = info.artist
    deck.album = info.album
    deck.hue = info.hue
    deck.duration = buffer.duration
    deck.originalBpm = info.bpm || 120
    deck.key = info.key || '—'
    deck.gridOffset = info.gridOffset || 0
    deck.cues = info.cues.map((cue) => cue) as CueSlots
    deck.mainCue = info.mainCue || 0
    deck.waveform = info.waveform
    deck.loopOn = false
    deck.loopBeats = null
    deck.loopIn = null
    deck.loopOut = null
    deck.loopStart = 0
    deck.loopEnd = 0
    deck.playing = false
    deck.braking = false
    deck.reverse = false
    deck.release = null
    deck.synced = false
    this.finishPlayClock(id)
    if (info.pitchRange) deck.pitchRange = info.pitchRange
    if (info.pitch != null) this.setPitch(id, info.pitch)
    else this.setPitch(id, 0)
    if (this.autoCue && !(info.mainCue > 0.02) && info.playhead == null) {
      deck.mainCue = firstAudible(buffer)
    }
    const start = info.playhead ?? deck.mainCue ?? 0
    this.seek(id, start)
    this.post(id, { type: 'keylock', value: deck.keyLock })
    this.post(id, { type: 'slip', value: deck.slip })
    this.updateFxBpm()
    if (info.autoplay) this.play(id)
    this.emit()
  }

  cloneDeck(from: DeckId, to: DeckId, syncPlayhead: boolean) {
    const source = this.decks[from]
    if (source.youtube && source.loaded) {
      this.loadYoutubeDeck(to, {
        trackId: source.trackId || '',
        title: source.title,
        artist: source.artist,
        album: source.album,
        bpm: source.originalBpm,
        key: source.key,
        gridOffset: source.gridOffset,
        hue: source.hue,
        cues: source.cues.map((cue) => cue) as CueSlots,
        mainCue: source.mainCue,
        waveform: null,
        videoId: source.videoId,
        youtubeSongId: source.youtubeSongId,
        duration: source.duration,
      })
      this.flash(`Cloned ${source.title} onto Deck ${to}.`)
      return
    }
    const buffer = this.runtime[from].buffer
    if (!buffer || !source.loaded) {
      this.flash('Load a track before cloning.')
      return
    }
    this.loadToDeck(to, buffer, {
      trackId: source.trackId || '',
      title: source.title,
      artist: source.artist,
      album: source.album,
      bpm: source.originalBpm,
      key: source.key,
      gridOffset: source.gridOffset,
      hue: source.hue,
      cues: source.cues.map((cue) => cue) as CueSlots,
      mainCue: source.mainCue,
      waveform: source.waveform,
      playhead: syncPlayhead ? source.playhead : source.mainCue,
      pitch: source.pitch,
      pitchRange: source.pitchRange,
      autoplay: syncPlayhead && source.playing,
    })
    this.flash(syncPlayhead ? `Phased ${source.title} onto Deck ${to}.` : `Cloned ${source.title} onto Deck ${to}.`)
  }

  togglePlay(id: DeckId) {
    if (this.decks[id].playing) this.pause(id)
    else this.play(id)
  }

  setDualYoutubePlay(on: boolean) {
    this.dualYoutubePlay = on
    saveDualYoutubePlay(on)
    setYoutubeDualPlay(on)
    if (!on && this.decks.A.youtube && this.decks.B.youtube && this.decks.A.playing && this.decks.B.playing) {
      const keep = this.masterDeck
      this.pause(keep === 'A' ? 'B' : 'A')
    }
    this.flash(on ? 'Dual YouTube Play is on. Both YouTube decks can play together.' : 'Dual YouTube Play is off. Starting a YouTube deck pauses the other YouTube deck.')
    this.emit()
  }

  private yieldOtherYoutubeDeck(id: DeckId) {
    if (this.dualYoutubePlay) return
    const other: DeckId = id === 'A' ? 'B' : 'A'
    if (this.decks[other].youtube && this.decks[other].playing) this.pause(other)
  }

  play(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded) {
      this.flash(`Load a track onto Deck ${id} first.`)
      return
    }
    const end = this.trackEnd(id)
    if (Number.isFinite(end) && deck.playhead >= end - 0.05) this.seek(id, deck.mainCue || 0)
    deck.playing = true
    deck.braking = false
    this.post(id, { type: 'brake', value: false })
    this.post(id, { type: 'tempo', value: deck.tempoRate })
    this.post(id, { type: 'playing', value: true })
    if (deck.youtube) {
      this.yieldOtherYoutubeDeck(id)
      const hold = this.youtubeHold[id]
      if (hold) hold.resume = true
      else {
        playYoutubeDeck(id)
        rateYoutubeDeck(id, deck.tempoRate)
        this.syncYoutubeVolumes()
      }
    }
    if (!this.masterLocked && !this.decks[this.masterDeck].playing) this.masterDeck = id
    this.startPlayClock(id)
    this.updateFxBpm()
    this.emit()
  }

  pause(id: DeckId) {
    const deck = this.decks[id]
    deck.playing = false
    deck.braking = false
    this.finishPlayClock(id)
    this.post(id, { type: 'playing', value: false })
    this.post(id, { type: 'brake', value: false })
    if (deck.youtube) {
      const hold = this.youtubeHold[id]
      if (hold) hold.resume = false
      pauseYoutubeDeck(id)
    }
    this.emit()
  }

  cueDown(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    if (deck.playing) {
      this.pause(id)
      this.seek(id, deck.mainCue)
      return
    }
    if (Math.abs(deck.playhead - deck.mainCue) > 0.03) {
      this.seek(id, deck.mainCue)
      return
    }
    this.heldCue[id] = -1
    this.post(id, { type: 'playing', value: true })
    if (deck.youtube) {
      this.yieldOtherYoutubeDeck(id)
      playYoutubeDeck(id)
    }
  }

  cueUp(id: DeckId) {
    if (this.heldCue[id] !== -1) return
    this.heldCue[id] = null
    this.post(id, { type: 'playing', value: false })
    if (this.decks[id].youtube) pauseYoutubeDeck(id)
    this.seek(id, this.decks[id].mainCue)
  }

  setMainCue(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    deck.mainCue = this.quantize ? this.snapBeat(deck, deck.playhead) : deck.playhead
    this.persistCues(id)
    this.flash('Main cue set.')
  }

  seek(id: DeckId, seconds: number) {
    const deck = this.decks[id]
    const end = this.trackEnd(id)
    const sec = clamp(seconds, 0, Number.isFinite(end) ? Math.max(0, end - 0.01) : Math.max(0, seconds))
    deck.playhead = sec
    deck.sliphead = sec
    this.playheadStamp[id] = performance.now()
    this.post(id, { type: 'seek', sample: Math.floor(sec * this.sampleRate) })
    if (deck.youtube) {
      const hold = this.youtubeHold[id]
      if (hold) hold.target = sec
      seekYoutubeDeck(id, sec, true)
    }
  }

  scratch(id: DeckId, rate: number, seconds?: number) {
    if (!this.decks[id].loaded) return
    if (this.decks[id].youtube) {
      this.scrubYoutube(id, seconds ?? 0)
      return
    }
    this.scratching[id] = true
    this.post(id, { type: 'scratch', active: true, rate })
  }

  endScratch(id: DeckId) {
    if (this.decks[id].youtube) {
      this.releaseYoutubeScrub(id)
      return
    }
    this.scratching[id] = false
    this.post(id, { type: 'scratch', active: false, rate: 0 })
    if (this.decks[id].slip) this.post(id, { type: 'returnSlip' })
  }

  bend(id: DeckId, amount: number) {
    const next = clamp(amount, -0.16, 0.16)
    if (this.decks[id].youtube) {
      this.nudgeYoutube(id, next)
      return
    }
    this.post(id, { type: 'bend', value: next })
  }

  endBend(id: DeckId) {
    if (this.decks[id].youtube) {
      this.endYoutubeNudge(id)
      return
    }
    this.post(id, { type: 'bend', value: 0 })
  }

  youtubeTurnSeconds(turns: number) {
    return turns * YOUTUBE_SECONDS_PER_TURN
  }

  private scrubYoutube(id: DeckId, seconds: number) {
    const deck = this.decks[id]
    if (!deck.youtube) return
    this.endYoutubeNudge(id, false)
    let hold = this.youtubeHold[id]
    if (!hold) {
      hold = { resume: deck.playing, target: deck.playhead, lastSeek: 0, timer: 0 }
      this.youtubeHold[id] = hold
      pauseYoutubeDeck(id)
    }
    const limit = deck.duration > 0 ? Math.max(0, deck.duration - 0.01) : Number.POSITIVE_INFINITY
    hold.target = clamp(hold.target + seconds, 0, limit)
    deck.playhead = hold.target
    deck.sliphead = hold.target
    this.queueYoutubeSeek(id, false)
    this.emit()
  }

  private releaseYoutubeScrub(id: DeckId) {
    const hold = this.youtubeHold[id]
    const deck = this.decks[id]
    if (!hold || !deck.youtube) return
    window.clearTimeout(hold.timer)
    this.youtubeHold[id] = null
    const limit = deck.duration > 0 ? Math.max(0, deck.duration - 0.01) : hold.target
    const target = clamp(hold.target, 0, limit)
    deck.playhead = target
    deck.sliphead = target
    seekYoutubeDeck(id, target, true)
    if (hold.resume) {
      deck.playing = true
      this.yieldOtherYoutubeDeck(id)
      playYoutubeDeck(id)
      rateYoutubeDeck(id, deck.tempoRate)
      this.syncYoutubeVolumes()
    } else {
      deck.playing = false
      pauseYoutubeDeck(id)
    }
    this.emit()
  }

  private queueYoutubeSeek(id: DeckId, exact: boolean) {
    const hold = this.youtubeHold[id]
    if (!hold) return
    const send = () => {
      const current = this.youtubeHold[id]
      if (!current) return
      current.timer = 0
      current.lastSeek = performance.now()
      seekYoutubeDeck(id, current.target, exact)
    }
    if (exact) {
      window.clearTimeout(hold.timer)
      send()
      return
    }
    const wait = YOUTUBE_SCRUB_SEEK_MS - (performance.now() - hold.lastSeek)
    if (wait <= 0) {
      window.clearTimeout(hold.timer)
      send()
      return
    }
    if (hold.timer) return
    hold.timer = window.setTimeout(send, wait)
  }

  private nudgeYoutube(id: DeckId, amount: number) {
    const deck = this.decks[id]
    if (!deck.youtube || this.youtubeHold[id]) return
    if (!deck.playing) return
    let nudge = this.youtubeNudge[id]
    if (!nudge) {
      nudge = { amount, timer: 0, last: performance.now(), owed: 0 }
      this.youtubeNudge[id] = nudge
      nudge.timer = window.setInterval(() => this.tickYoutubeNudge(id), 80)
    }
    nudge.amount = amount
    const desired = deck.tempoRate * (1 + amount)
    rateYoutubeDeck(id, nearestYoutubeRate(id, desired))
  }

  private tickYoutubeNudge(id: DeckId) {
    const deck = this.decks[id]
    const nudge = this.youtubeNudge[id]
    if (!nudge || !deck.youtube || !deck.playing) return
    const now = performance.now()
    const dt = Math.min(0.2, Math.max(0, (now - nudge.last) / 1000))
    nudge.last = now
    const desired = deck.tempoRate * (1 + nudge.amount)
    const actual = nearestYoutubeRate(id, desired)
    nudge.owed += (desired - actual) * dt
    const live = youtubeDeckTime(id) || deck.playhead
    const limit = deck.duration > 0 ? Math.max(0, deck.duration - 0.01) : live + nudge.owed
    const target = clamp(live + nudge.owed, 0, limit)
    deck.playhead = target
    deck.sliphead = target
    if (Math.abs(nudge.owed) >= 0.03) {
      seekYoutubeDeck(id, target, false)
      nudge.owed = 0
    }
  }

  private endYoutubeNudge(id: DeckId, restore = true) {
    const nudge = this.youtubeNudge[id]
    if (!nudge) return
    window.clearInterval(nudge.timer)
    this.youtubeNudge[id] = null
    if (!restore || !this.decks[id].youtube) return
    rateYoutubeDeck(id, this.decks[id].tempoRate)
    seekYoutubeDeck(id, this.decks[id].playhead, true)
  }

  private clearYoutubeGesture(id: DeckId) {
    const hold = this.youtubeHold[id]
    if (hold) window.clearTimeout(hold.timer)
    this.youtubeHold[id] = null
    const nudge = this.youtubeNudge[id]
    if (nudge) window.clearInterval(nudge.timer)
    this.youtubeNudge[id] = null
  }

  setPitch(id: DeckId, percent: number) {
    const deck = this.decks[id]
    deck.pitch = clamp(percent, -deck.pitchRange, deck.pitchRange)
    deck.tempoRate = 1 + deck.pitch / 100
    deck.effectiveBpm = deck.originalBpm * deck.tempoRate
    deck.synced = false
    this.post(id, { type: 'tempo', value: deck.tempoRate })
    if (deck.youtube && !this.youtubeNudge[id]) rateYoutubeDeck(id, deck.tempoRate)
    this.updateFxBpm()
    if (!this.automixing) this.emit()
  }

  setPitchRange(id: DeckId, range: PitchRange) {
    const deck = this.decks[id]
    deck.pitchRange = range
    this.setPitch(id, deck.pitch)
    this.emit()
  }

  resetPitch(id: DeckId) {
    this.setPitch(id, 0)
    this.emit()
  }

  toggleKeyLock(id: DeckId) {
    const deck = this.decks[id]
    deck.keyLock = !deck.keyLock
    this.post(id, { type: 'keylock', value: deck.keyLock && this.usingWorklet })
    if (deck.keyLock && !this.usingWorklet) this.flash('Key Lock needs the AudioWorklet engine. Tempo will still change pitch on this player.')
    this.emit()
  }

  toggleSlip(id: DeckId) {
    const deck = this.decks[id]
    deck.slip = !deck.slip
    this.post(id, { type: 'slip', value: deck.slip })
    this.emit()
  }

  brake(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.playing) return
    deck.braking = true
    this.post(id, { type: 'brake', value: true })
    this.emit()
  }

  /** Live playback clock in track seconds. YouTube reads the player; audio decks interpolate between position reports. */
  livePlayhead(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded) return 0
    if (deck.youtube) {
      if (this.youtubeHold[id]) return deck.playhead
      const sample = youtubeDeckTime(id)
      if (sample === 0 && deck.playhead > 0.05 && !deck.playing) return deck.playhead
      const now = performance.now()
      const clock = this.youtubeClock[id]
      if (!clock || Math.abs(sample - clock.sample) > 0.001) {
        this.youtubeClock[id] = { sample, at: now }
        return sample
      }
      if (deck.playing && !deck.braking) {
        const age = (now - clock.at) / 1000
        if (age > 0 && age < 0.32) return clock.sample + age * deck.tempoRate * (deck.reverse ? -1 : 1)
      }
      return clock.sample
    }
    const stamp = this.playheadStamp[id]
    if (!deck.playing || deck.braking || this.scratching[id] || !stamp) return deck.playhead
    const age = (performance.now() - stamp) / 1000
    if (age <= 0 || age > 0.06) return deck.playhead
    const dir = deck.reverse ? -1 : 1
    let next = deck.playhead + age * deck.tempoRate * dir
    if (deck.loopOn && deck.loopEnd > deck.loopStart) {
      const len = deck.loopEnd - deck.loopStart
      if (len > 0.01) {
        while (next >= deck.loopEnd) next -= len
        while (next < deck.loopStart) next += len
      }
    }
    return Math.max(0, next)
  }

  /** Beat phase in [0, 1) from the live playhead, original BPM, and beat-grid offset. */
  beatPhase(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded || !(deck.originalBpm > 0)) return 0
    const beat = 60 / deck.originalBpm
    const pos = this.livePlayhead(id) - deck.gridOffset
    return ((pos / beat) % 1 + 1) % 1
  }

  /**
   * Phase-only sync. Nudges this deck's playhead by the shortest ±0.5 beat
   * so its beat phase matches the other deck. Does not change pitch or tempo.
   */
  syncPhase(id: DeckId) {
    const other: DeckId = id === 'A' ? 'B' : 'A'
    const self = this.decks[id]
    const ref = this.decks[other]
    if (!self.loaded || !(self.originalBpm > 0)) {
      this.flash(`Load a song with BPM on Deck ${id} first.`)
      return false
    }
    if (!ref.loaded || !(ref.originalBpm > 0)) {
      this.flash(`Load a song with BPM on Deck ${other}, then tap Phase.`)
      return false
    }
    let delta = this.beatPhase(other) - this.beatPhase(id)
    delta -= Math.round(delta)
    const beat = 60 / self.originalBpm
    this.seek(id, this.livePlayhead(id) + delta * beat)
    this.emit()
    this.flash(`Deck ${id} beat phase locked to Deck ${other}. Tempo unchanged.`)
    return true
  }

  sync(id: DeckId) {
    const other: DeckId = id === 'A' ? 'B' : 'A'
    const slave = this.decks[id]
    const master = this.decks[other]
    if (!slave.loaded || !master.loaded) {
      this.flash('Load both decks, then press SYNC.')
      return
    }
    const target = musicalTargetBpm(master.effectiveBpm, slave.originalBpm)
    this.setTempoFromRate(id, target / slave.originalBpm)
    const late = this.phaseError(id, other)
    this.seek(id, this.decks[id].playhead + late * this.decks[id].tempoRate)
    slave.synced = true
    master.synced = false
    this.masterDeck = other
    this.updateFxBpm()
    this.flash(`Deck ${id} locked to ${this.decks[id].effectiveBpm.toFixed(1)} BPM.`)
  }

  tap(id: DeckId) {
    const now = performance.now()
    this.taps[id] = this.taps[id].filter((tap) => now - tap < 2200)
    this.taps[id].push(now)
    if (this.taps[id].length < 3) return
    const intervals: number[] = []
    for (let i = 1; i < this.taps[id].length; i++) intervals.push(this.taps[id][i] - this.taps[id][i - 1])
    const bpm = 60000 / (intervals.reduce((sum, value) => sum + value, 0) / intervals.length)
    const target = musicalTargetBpm(bpm, this.decks[id].originalBpm)
    this.setTempoFromRate(id, target / this.decks[id].originalBpm)
    this.emit()
  }

  beatJump(id: DeckId, beats: number) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    const beat = 60 / deck.originalBpm
    if (deck.loopOn) {
      const shift = beats * beat
      const end = this.trackEnd(id)
      deck.loopStart = clamp(deck.loopStart + shift, 0, Number.isFinite(end) ? Math.max(0, end - 0.05) : Math.max(0, deck.loopStart + shift))
      deck.loopEnd = clamp(deck.loopEnd + shift, deck.loopStart + 0.05, Number.isFinite(end) ? end : deck.loopEnd + shift)
      deck.loopIn = deck.loopStart
      deck.loopOut = deck.loopEnd
      this.postLoop(id)
      this.seek(id, clamp(deck.playhead + shift, deck.loopStart, deck.loopEnd - 0.01))
      this.emit()
      return
    }
    this.seek(id, deck.playhead + beats * beat)
  }

  setAutoLoop(id: DeckId, beats: number, force = false) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    if (!force && deck.loopOn && deck.loopBeats === beats) {
      this.exitLoop(id)
      return
    }
    const beat = 60 / deck.originalBpm
    const mark = this.markTime(id)
    const start = this.quantize ? this.snapBeat(deck, mark) : mark
    const end = this.trackEnd(id)
    deck.loopStart = clamp(start, 0, Number.isFinite(end) ? end : Math.max(0, start))
    deck.loopEnd = Math.min(end, deck.loopStart + beats * beat)
    deck.loopOn = deck.loopEnd - deck.loopStart > 0.01
    deck.loopBeats = beats
    deck.loopIn = deck.loopStart
    deck.loopOut = deck.loopEnd
    this.postLoop(id)
    this.emit()
  }

  loopIn(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded) {
      this.flash(`Load a track onto Deck ${id} first.`)
      return
    }
    const mark = this.markTime(id)
    const marked = this.quantize ? this.snapBeat(deck, mark) : mark
    const end = this.trackEnd(id)
    deck.loopIn = clamp(marked, 0, Number.isFinite(end) ? Math.max(0, end - 0.05) : Math.max(0, marked))
    deck.loopOut = null
    this.flash('IN set. Move the playhead forward, then tap OUT.')
    this.emit()
  }

  loopOut(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded) {
      this.flash(`Load a track onto Deck ${id} first.`)
      return
    }
    if (deck.loopIn == null) {
      this.flash('Tap IN first, then move forward and tap OUT.')
      return
    }
    const beat = 60 / Math.max(1, deck.originalBpm)
    const mark = this.markTime(id)
    let end = this.quantize ? this.snapBeat(deck, mark) : mark
    if (end + 0.001 < deck.loopIn) {
      this.flash('OUT is before IN. Move past the IN marker, then tap OUT.')
      return
    }
    let lengthened = false
    if (end < deck.loopIn + 0.25) {
      end = this.quantize ? deck.loopIn + beat : deck.loopIn + 0.25
      if (end < deck.loopIn + 0.25) end = deck.loopIn + 0.25
      lengthened = true
    }
    end = Math.min(this.trackEnd(id), end)
    if (end < deck.loopIn + 0.05) {
      this.flash('The track ends too soon for an OUT point.')
      return
    }
    deck.loopOut = end
    deck.loopStart = deck.loopIn
    deck.loopEnd = end
    deck.loopOn = true
    deck.loopBeats = (end - deck.loopStart) / beat
    this.postLoop(id)
    this.flash(lengthened ? 'OUT was too close to IN, so the loop was lengthened.' : 'Loop locked from IN to OUT.')
    this.emit()
  }

  loopHalve(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loopOn) {
      this.flash('Start a loop before using /2.')
      return
    }
    const length = Math.max(0.25, (deck.loopEnd - deck.loopStart) / 2)
    deck.loopEnd = Math.min(this.trackEnd(id), deck.loopStart + length)
    deck.loopOut = deck.loopEnd
    deck.loopBeats = length / (60 / deck.originalBpm)
    this.postLoop(id)
    this.flash('Loop halved.')
    this.emit()
  }

  loopDouble(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loopOn) {
      this.flash('Start a loop before using ×2.')
      return
    }
    const length = (deck.loopEnd - deck.loopStart) * 2
    deck.loopEnd = Math.min(this.trackEnd(id), deck.loopStart + length)
    deck.loopOut = deck.loopEnd
    deck.loopBeats = (deck.loopEnd - deck.loopStart) / (60 / deck.originalBpm)
    this.postLoop(id)
    this.flash('Loop doubled.')
    this.emit()
  }

  reloop(id: DeckId) {
    const deck = this.decks[id]
    if (deck.loopEnd <= deck.loopStart) {
      this.flash('Set a loop with IN and OUT, or tap a loop length, before Reloop.')
      return
    }
    deck.loopOn = true
    this.seek(id, deck.loopStart)
    this.postLoop(id)
    this.flash('Reloop.')
    if (!deck.playing) this.play(id)
    else this.emit()
  }

  exitLoop(id: DeckId) {
    const deck = this.decks[id]
    deck.loopOn = false
    deck.loopBeats = null
    this.postLoop(id)
    if (deck.slip) this.post(id, { type: 'returnSlip' })
    this.flash('Loop exited. IN and OUT stay marked for Reloop or Capture Loop.')
    this.emit()
  }

  loopRoll(id: DeckId, beats: number, down: boolean) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    if (down) {
      this.rollSnap[id] = { on: deck.loopOn, start: deck.loopStart, end: deck.loopEnd, beats: deck.loopBeats }
      this.post(id, { type: 'mark' })
      this.setAutoLoop(id, beats, true)
      return
    }
    const snap = this.rollSnap[id]
    deck.loopOn = !!snap?.on
    deck.loopStart = snap?.start ?? deck.loopStart
    deck.loopEnd = snap?.end ?? deck.loopEnd
    deck.loopBeats = snap?.on ? snap.beats : null
    this.postLoop(id)
    this.post(id, { type: 'returnMark' })
    this.rollSnap[id] = null
    this.emit()
  }

  onCuePad(id: DeckId, index: number, down: boolean) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    const cue = deck.cues[index]
    if (down) {
      if (cue == null) {
        deck.cues[index] = this.quantize ? this.snapBeat(deck, deck.playhead) : deck.playhead
        this.persistCues(id)
        this.emit()
        return
      }
      if (deck.slip) {
        this.post(id, { type: 'mark' })
        this.heldCue[id] = index
      }
      this.seek(id, cue)
      if (!deck.playing) this.play(id)
      if (this.gateCue) this.heldCue[id] = index
    } else if (this.heldCue[id] === index) {
      this.heldCue[id] = null
      if (this.gateCue) {
        this.pause(id)
        this.seek(id, cue ?? deck.mainCue)
      } else {
        this.post(id, { type: 'returnMark' })
      }
    }
  }

  clearCue(id: DeckId, index: number) {
    this.decks[id].cues[index] = null
    this.persistCues(id)
    this.emit()
  }

  private persistCues(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.trackId) return
    const cues = deck.cues.map((cue) => cue) as CueSlots
    this.onCueChange?.(id, deck.trackId, cues, deck.mainCue)
  }

  setStem(id: DeckId, stem: StemId, level: number) {
    const value = clamp(level, 0, 1.5)
    this.decks[id].stems[stem].level = value
    this.runtime[id].stems.setLevel(stem, value)
    this.emit()
  }

  toggleStemMute(id: DeckId, stem: StemId) {
    const state = this.decks[id].stems[stem]
    state.mute = !state.mute
    if (state.mute) state.solo = false
    this.runtime[id].stems.setMute(stem, state.mute)
    this.emit()
  }

  toggleStemSolo(id: DeckId, stem: StemId) {
    const stems = this.decks[id].stems
    stems[stem].solo = !stems[stem].solo
    if (stems[stem].solo) stems[stem].mute = false
    this.runtime[id].stems.setSolo(stem, stems[stem].solo)
    this.emit()
  }

  setTrim(id: DeckId, value: number) {
    this.decks[id].trim = clamp(value, 0, 1)
    this.runtime[id].trim.gain.setTargetAtTime(trimGain(this.decks[id].trim), this.ctx!.currentTime, 0.01)
    this.emit()
  }

  setEq(id: DeckId, band: EqBand, value: number) {
    this.decks[id].eq[band] = clamp(value, 0, 1)
    this.runtime[id].eq.set(band, this.decks[id].eq[band])
    if (!this.automixing) this.emit()
  }

  toggleEqKill(id: DeckId, band: EqBand) {
    this.decks[id].eqKill[band] = !this.decks[id].eqKill[band]
    this.runtime[id].eq.setKill(band, this.decks[id].eqKill[band])
    this.emit()
  }

  setFilter(id: DeckId, value: number) {
    this.decks[id].filter = clamp(value, 0, 1)
    this.applyColor(id)
    if (!this.automixing) this.emit()
  }

  setColorFx(type: ColorFxId) {
    this.colorFx = type
    this.applyColor('A')
    this.applyColor('B')
    this.emit()
  }

  setColorParam(value: number) {
    this.colorParam = clamp(value, 0, 1)
    this.applyColor('A')
    this.applyColor('B')
    this.emit()
  }

  applySettings() {
    const settings = readSettings()
    this.needleLock = settings.needleLock
    this.autoCue = settings.autoCue
    this.loadLock = settings.loadLock
    this.colorFx = settings.colorFx
    this.colorParam = settings.colorParam
    this.gateCue = settings.gateCue
    this.masterLocked = settings.masterLocked
    if (this.runtime) {
      this.applyColor('A')
      this.applyColor('B')
    }
    this.emit()
  }

  allowLoad(id: DeckId) {
    if (!this.loadLock || !this.decks[id].playing) return true
    const now = Date.now()
    if (now - this.loadArmed[id] < 4000) {
      this.loadArmed[id] = 0
      return true
    }
    this.loadArmed[id] = now
    this.flash(`Deck ${id} is playing — tap again to replace`)
    return false
  }

  setNeedleLock(on: boolean) {
    this.needleLock = on
    this.emit()
  }

  forceMaster(id: DeckId) {
    this.masterDeck = id
    this.masterLocked = true
    this.flash(`Deck ${id} is the master deck.`)
    this.emit()
  }

  setLoopAdjust(id: DeckId, edge: 'in' | 'out' | null) {
    this.loopAdjust[id] = edge
    this.flash(edge ? `Adjusting ${edge.toUpperCase()}. Drag the waveform or nudge the jog.` : 'Loop adjust off.')
    this.emit()
  }

  nudgeLoop(id: DeckId, frames: number) {
    const deck = this.decks[id]
    const edge = this.loopAdjust[id]
    if (!edge || !deck.loaded) return
    const delta = frames / Math.max(1, this.sampleRate)
    if (edge === 'in' && deck.loopIn != null) {
      deck.loopIn = clamp(deck.loopIn + delta, 0, (deck.loopOut ?? this.trackEnd(id)) - 0.05)
      deck.loopStart = deck.loopIn
    }
    if (edge === 'out' && deck.loopOut != null) {
      deck.loopOut = clamp(deck.loopOut + delta, (deck.loopIn ?? 0) + 0.05, this.trackEnd(id))
      deck.loopEnd = deck.loopOut
    }
    this.postLoop(id)
    this.emit()
  }

  retrigger(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loopOn) {
      this.flash('Start a loop before retrigger.')
      return
    }
    this.seek(id, deck.loopStart)
    this.flash('Loop retrigger.')
  }

  toggleReverse(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    if (deck.youtube) {
      this.flash('Reverse needs a linked MP3. YouTube Stream can play, cue, loop, and change speed.')
      return
    }
    deck.reverse = !deck.reverse
    this.post(id, { type: 'reverse', value: deck.reverse })
    window.clearTimeout(this.reverseTimer[id])
    if (deck.reverse && deck.slip) {
      const beats = 8 * (60 / Math.max(1, deck.originalBpm)) * 1000
      this.reverseTimer[id] = window.setTimeout(() => {
        if (!this.decks[id].reverse) return
        this.decks[id].reverse = false
        this.post(id, { type: 'reverse', value: false })
        this.post(id, { type: 'returnSlip' })
        this.emit()
      }, beats)
    }
    this.emit()
  }

  startRelease(id: DeckId, kind: ReleaseKind, latch = false) {
    const deck = this.decks[id]
    if (!deck.loaded) return
    if (deck.youtube && (kind.startsWith('brake') || kind.startsWith('spin') || kind === 'build')) {
      this.flash('Release FX needs a linked MP3 on this deck.')
      return
    }
    this.stopRelease(id, false)
    deck.release = kind
    this.post(id, { type: 'mark' })
    if (kind === 'brake-short' || kind === 'brake-long') {
      deck.braking = true
      this.post(id, { type: 'brake', value: true })
    } else if (kind === 'spin-short' || kind === 'spin-long') {
      this.post(id, { type: 'reverse', value: true })
      this.scratch(id, kind === 'spin-short' ? -2.4 : -1.4)
    } else if (kind === 'echo') {
      this.setAutoLoop(id, 1, true)
      this.setFx(0, { type: 'echo', on: true, assign: id, mix: 0.7 })
    } else if (kind === 'build') {
      this.setAutoLoop(id, 1, true)
      let beats = 1
      this.buildTimer[id] = window.setInterval(() => {
        beats = Math.max(0.125, beats / 2)
        this.setAutoLoop(id, beats, true)
      }, Math.max(180, (60 / Math.max(1, deck.effectiveBpm)) * 1000))
    } else if (kind === 'mute') {
      this.runtime[id]?.releaseGain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.01)
    } else if (kind === 'duck') {
      const beat = Math.max(120, (60 / Math.max(1, deck.effectiveBpm)) * 500)
      let high = true
      this.duckTimer[id] = window.setInterval(() => {
        high = !high
        this.runtime[id]?.releaseGain.gain.setTargetAtTime(high ? 0.85 : 0.18, this.ctx!.currentTime, 0.03)
      }, beat)
    }
    if (latch) this.flash(`${kind} latched on Deck ${id}.`)
    this.emit()
  }

  stopRelease(id: DeckId, restore = true) {
    const deck = this.decks[id]
    window.clearInterval(this.duckTimer[id])
    window.clearInterval(this.buildTimer[id])
    window.clearTimeout(this.releaseTimer[id])
    if (this.runtime?.[id]) this.runtime[id].releaseGain.gain.setTargetAtTime(1, this.ctx?.currentTime || 0, 0.02)
    if (deck.release?.startsWith('spin')) this.endScratch(id)
    if (deck.release?.startsWith('brake')) {
      deck.braking = false
      this.post(id, { type: 'brake', value: false })
    }
    if (deck.release === 'echo') this.setFx(0, { on: false })
    if (deck.release === 'build' || deck.release === 'echo') this.exitLoop(id)
    if (deck.reverse && deck.release?.startsWith('spin')) {
      deck.reverse = false
      this.post(id, { type: 'reverse', value: false })
    }
    deck.release = null
    if (restore) {
      this.post(id, { type: 'returnMark' })
      if (!deck.playing && deck.loaded) this.play(id)
    }
    this.emit()
  }

  setFader(id: DeckId, value: number) {
    this.decks[id].fader = clamp(value, 0, 1)
    this.runtime[id].fader.gain.setTargetAtTime(faderGain(this.decks[id].fader), this.ctx!.currentTime, 0.008)
    this.syncYoutubeVolumes()
    this.emit()
  }

  toggleChannelCue(id: DeckId) {
    this.decks[id].cue = !this.decks[id].cue
    this.runtime[id].cueSend.gain.setTargetAtTime(this.decks[id].cue ? 1 : 0, this.ctx!.currentTime, 0.01)
    this.emit()
  }

  setCrossfader(value: number, fromUser = false) {
    if (fromUser && this.automixing) this.cancelAutomix()
    this.crossfader = clamp(value, 0, 1)
    this.applyCrossfader()
    this.syncYoutubeVolumes()
    if (!this.automixing) this.emit()
  }

  setCurve(curve: CrossCurve) {
    this.curve = curve
    this.applyCrossfader()
    this.syncYoutubeVolumes()
    this.emit()
  }

  setHamster(on: boolean) {
    this.hamster = on
    this.applyCrossfader()
    this.syncYoutubeVolumes()
    this.emit()
  }

  setMaster(value: number) {
    this.master = clamp(value, 0, 1)
    this.masterFader.gain.setTargetAtTime(this.master, this.ctx!.currentTime, 0.01)
    this.syncYoutubeVolumes()
    this.emit()
  }

  setCueMaster(value: number) {
    this.cueMaster = clamp(value, 0, 1)
    this.applyOutput()
    this.emit()
  }

  setCueVolume(value: number) {
    this.cueVolume = clamp(value, 0, 1)
    this.applyOutput()
    this.emit()
  }

  toggleSamplerCue() {
    this.cueSampler = !this.cueSampler
    this.samplerCue.gain.setTargetAtTime(this.cueSampler ? 1 : 0, this.ctx!.currentTime, 0.01)
    this.emit()
  }

  setFx(index: 0 | 1, patch: Partial<FxState>) {
    const fx = this.fxUnits[index]
    const state = this.fx[index]
    const assignChanged = patch.assign != null && patch.assign !== state.assign
    const powerChanged = patch.on != null && patch.on !== state.on
    if (patch.type) {
      state.type = patch.type
      fx.setType(patch.type)
    }
    if (patch.mix != null) {
      state.mix = clamp(patch.mix, 0, 1)
      fx.setMix(state.mix)
    }
    if (patch.division != null) {
      state.division = patch.division
      fx.setDivision(state.division)
    }
    if (patch.assign) state.assign = patch.assign
    if (patch.on != null) state.on = patch.on
    fx.assign = state.assign
    const applyPower = () => {
      fx.setOn(state.on)
      if (assignChanged || powerChanged || patch.on != null) this.wireFx()
      if (state.type === 'vinylbrake' && (state.assign === 'A' || state.assign === 'B')) {
        const deckId = state.assign
        if (state.on) this.brake(deckId)
        else if (this.decks[deckId].braking) {
          this.decks[deckId].braking = false
          this.post(deckId, { type: 'brake', value: false })
          if (!this.decks[deckId].playing) this.play(deckId)
        }
      }
      this.emit()
    }
    if (patch.on != null && this.quantize && (state.assign === 'A' || state.assign === 'B') && this.decks[state.assign].playing) {
      const wait = this.timeToBeat(this.decks[state.assign]) * 1000
      window.setTimeout(applyPower, Math.max(0, wait))
      this.emit()
      return
    }
    applyPower()
  }

  holdFx(index: 0 | 1, on: boolean, division?: number) {
    this.fxHold[index] = on
    const patch: Partial<FxState> = { on }
    if (division != null) patch.division = division
    this.setFx(index, patch)
  }

  setOutputMode(mode: OutputMode) {
    this.outputMode = mode
    this.applyOutput()
    void this.applySinks()
    this.emit()
  }

  setBusSource(bus: 'master' | 'cue' | 'booth', source: BusSource) {
    if (bus === 'master') this.masterSource = source
    if (bus === 'cue') this.cueSource = source
    if (bus === 'booth') this.boothSource = source
    this.applyOutput()
    this.emit()
  }

  async scanDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      this.routingNote = 'This browser does not list audio devices. Use Standard or Split-Cue.'
      this.emit()
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((track) => track.stop())
    } catch {
      this.routingNote = 'Microphone permission was skipped. Device names may be hidden, and that is fine.'
    }
    const list = await navigator.mediaDevices.enumerateDevices()
    this.devices = list
      .filter((device) => device.kind === 'audiooutput')
      .map((device, index) => ({
        deviceId: device.deviceId,
        label: device.label || `Output ${index + 1}`,
      }))
    if (!this.sinkSupported) {
      this.routingNote = 'This browser cannot assign separate output devices. Split-Cue still gives you master on the left and headphones on the right.'
    } else if (!this.devices.length) {
      this.routingNote = 'No extra outputs were found. The default device is still available.'
    } else {
      this.routingNote = `${this.devices.length} output device${this.devices.length === 1 ? '' : 's'} found.`
    }
    this.emit()
  }

  async setDevice(bus: 'master' | 'cue' | 'booth', deviceId: string) {
    if (bus === 'master') this.masterDevice = deviceId
    if (bus === 'cue') this.cueDevice = deviceId
    if (bus === 'booth') this.boothDevice = deviceId
    await this.applySinks()
    this.emit()
  }

  preview(buffer: AudioBuffer, cueOnly = false) {
    this.stopPreview()
    if (!this.ctx) return
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    src.connect(cueOnly ? this.cueBus : this.previewGain)
    src.start()
    this.previewSrc = src
    src.onended = () => {
      if (this.previewSrc === src) this.previewSrc = null
    }
  }

  stopPreview() {
    if (!this.previewSrc) return
    try {
      this.previewSrc.stop()
    } catch {
      /* already ended */
    }
    this.previewSrc = null
  }

  startAutomix() {
    const audible = this.audiblePosition()
    const outgoing: DeckId = audible <= 0.5 ? 'A' : 'B'
    const incoming: DeckId = outgoing === 'A' ? 'B' : 'A'
    if (!this.decks[incoming].loaded || !this.decks[outgoing].loaded) {
      this.flash('Load both decks before Auto Mix.')
      return
    }
    this.sync(incoming)
    if (!this.decks[outgoing].playing) this.play(outgoing)
    if (!this.decks[incoming].playing) this.play(incoming)
    const started = performance.now()
    const dur = (this.automixBeats * 60 * 1000) / Math.max(1, this.decks[outgoing].effectiveBpm)
    const startXf = this.crossfader
    const targetAudible = incoming === 'B' ? 1 : 0
    const targetRaw = this.hamster ? 1 - targetAudible : targetAudible
    const outEq = { ...this.decks[outgoing].eq }
    const inEq = { ...this.decks[incoming].eq }
    const outFilter = this.decks[outgoing].filter
    const inFilter = this.decks[incoming].filter
    this.automixRestore = () => {
      this.setEq(outgoing, 'low', outEq.low)
      this.setEq(outgoing, 'mid', outEq.mid)
      this.setEq(outgoing, 'high', outEq.high)
      this.setEq(incoming, 'low', inEq.low)
      this.setEq(incoming, 'mid', inEq.mid)
      this.setEq(incoming, 'high', inEq.high)
      this.setFilter(outgoing, outFilter)
      this.setFilter(incoming, inFilter)
    }
    this.automixing = true
    const step = () => {
      if (!this.automixing) return
      const t = clamp((performance.now() - started) / dur, 0, 1)
      const eased = t * t * (3 - 2 * t)
      this.setCrossfader(startXf + (targetRaw - startXf) * eased)
      if (this.automixStyle === 'bass') {
        const kill = t < 0.35 ? 1 : t > 0.65 ? 0 : 1 - (t - 0.35) / 0.3
        const bring = t < 0.35 ? 0 : t > 0.65 ? 1 : (t - 0.35) / 0.3
        this.setEq(outgoing, 'low', 0.5 * kill)
        this.setEq(incoming, 'low', 0.5 * bring)
      } else if (this.automixStyle === 'filter') {
        this.setFilter(outgoing, 0.5 + 0.48 * eased)
        this.setFilter(incoming, 0.02 + 0.48 * eased)
      }
      this.automixFrame++
      if (this.automixFrame % 3 === 0) this.emit()
      if (t < 1) requestAnimationFrame(step)
      else {
        this.automixing = false
        this.automixRestore?.()
        this.automixRestore = null
        this.masterDeck = incoming
        this.decks[incoming].synced = false
        this.flash(`Auto mix landed on Deck ${incoming}.`)
      }
    }
    requestAnimationFrame(step)
  }

  cancelAutomix() {
    if (!this.automixing) return
    this.automixing = false
    this.automixRestore?.()
    this.automixRestore = null
    this.emit()
  }

  private startPlayClock(id: DeckId) {
    const deck = this.decks[id]
    if (!deck.trackId) return
    const youtube = deck.trackId.startsWith('yt-')
    const refId = youtube ? deck.trackId.slice(3) : deck.trackId
    this.playClock[id] = {
      key: trackKey(youtube ? 'youtube' : 'track', refId),
      kind: youtube ? 'youtube' : 'track',
      refId,
      title: deck.title,
      artist: deck.artist,
      bpm: deck.originalBpm || null,
      started: performance.now(),
    }
  }

  private finishPlayClock(id: DeckId) {
    const clock = this.playClock[id]
    this.playClock[id] = null
    if (!clock) return
    notePlayed({
      key: clock.key,
      kind: clock.kind,
      refId: clock.refId,
      title: clock.title,
      artist: clock.artist,
      bpm: clock.bpm,
    }, (performance.now() - clock.started) / 1000)
  }

  phaseError(slave: DeckId, master: DeckId) {
    const s = this.decks[slave]
    const m = this.decks[master]
    if (!s.loaded || !m.loaded) return 0
    let diff = this.timeToBeat(s) - this.timeToBeat(m)
    const period = Math.min(60 / Math.max(1, s.effectiveBpm), 60 / Math.max(1, m.effectiveBpm))
    diff = ((diff % period) + period) % period
    if (diff > period / 2) diff -= period
    return diff
  }

  readMeters() {
    if (!this.runtime) return this.meters
    const next = {
      a: this.levelOf(this.runtime.A.analyser),
      b: this.levelOf(this.runtime.B.analyser),
      l: this.levelOf(this.anL),
      r: this.levelOf(this.anR),
    }
    this.smooth.a = Math.max(next.a, this.smooth.a * 0.82)
    this.smooth.b = Math.max(next.b, this.smooth.b * 0.82)
    this.smooth.l = Math.max(next.l, this.smooth.l * 0.82)
    this.smooth.r = Math.max(next.r, this.smooth.r * 0.82)
    this.meters = { ...this.smooth }
    if (this.recording.active && this.ctx) {
      this.recording.seconds = Math.max(0, this.ctx.currentTime - this.recStart)
      this.recording.peak = Math.max(this.recording.peak * 0.96, this.meters.l, this.meters.r)
      this.recording.bytes = this.recording.format === 'wav' ? this.recSamples * 4 : Math.floor(this.recording.seconds * 16_000)
      if (this.recording.seconds >= 12 * 60) void this.stopRecording()
    }
    return this.meters
  }

  startRecording(format: 'wav' | 'compressed') {
    if (!this.ctx || this.recording.active) return
    this.recording.format = format
    this.recording.active = true
    this.recording.seconds = 0
    this.recording.peak = 0
    this.recording.bytes = 0
    this.recSamples = 0
    this.recChunks = []
    this.recStart = this.ctx.currentTime
    const compressed = format === 'compressed' && typeof MediaRecorder !== 'undefined'
    const mime = compressed ? pickMime() : ''
    if (compressed && mime) {
      this.mediaParts = []
      this.mediaRec = new MediaRecorder(this.recordStream.stream, { mimeType: mime })
      this.mediaRec.ondataavailable = (event) => {
        if (event.data.size) this.mediaParts.push(event.data)
      }
      this.mediaRec.start(200)
    } else {
      if (format === 'compressed') this.flash('Compressed capture is unavailable here. Recording WAV instead.')
      this.recording.format = 'wav'
      this.recActive = true
      this.recNode?.port.postMessage({ type: 'start' })
    }
    this.emit()
  }

  async stopRecording() {
    if (!this.recording.active || !this.ctx) return null
    this.recording.active = false
    const duration = Math.max(0, this.ctx.currentTime - this.recStart)
    let blob: Blob
    let mime: string
    if (this.mediaRec && this.mediaRec.state !== 'inactive') {
      const recorder = this.mediaRec
      blob = await new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(this.mediaParts, { type: recorder.mimeType || 'audio/webm' }))
        recorder.stop()
      })
      mime = blob.type || 'audio/webm'
      this.mediaRec = null
    } else {
      this.recActive = false
      this.recNode?.port.postMessage({ type: 'stop' })
      const total = this.recChunks.reduce((sum, chunk) => sum + chunk.length, 0)
      const pcm = new Int16Array(total)
      let offset = 0
      for (const chunk of this.recChunks) {
        pcm.set(chunk, offset)
        offset += chunk.length
      }
      blob = encodeWavFromInt16(pcm, this.sampleRate)
      mime = 'audio/wav'
      this.recChunks = []
    }
    this.emit()
    this.onRecordingReady?.(blob, mime, duration)
    return { blob, mime, duration }
  }

  private pushPcm(left: Float32Array, right: Float32Array) {
    if (!this.recActive || !this.recording.active) return
    const pcm = new Int16Array(left.length * 2)
    for (let i = 0; i < left.length; i++) {
      const l = clamp(left[i] || 0, -1, 1)
      const r = clamp(right[i] || 0, -1, 1)
      pcm[i * 2] = l < 0 ? l * 0x8000 : l * 0x7fff
      pcm[i * 2 + 1] = r < 0 ? r * 0x8000 : r * 0x7fff
    }
    this.recChunks.push(pcm)
    this.recSamples += left.length
  }

  private applyDeckGains(id: DeckId) {
    const deck = this.decks[id]
    const runtime = this.runtime[id]
    const now = this.ctx!.currentTime
    runtime.trim.gain.setTargetAtTime(trimGain(deck.trim), now, 0.01)
    runtime.fader.gain.setTargetAtTime(faderGain(deck.fader), now, 0.01)
    runtime.cueSend.gain.value = deck.cue ? 1 : 0
    for (const band of EQ_BANDS) runtime.eq.set(band, deck.eq[band])
    runtime.filter.set(deck.filter)
    this.applyColor(id)
    for (const stem of STEM_IDS) runtime.stems.setLevel(stem, deck.stems[stem].level)
  }

  private applyColor(id: DeckId) {
    const runtime = this.runtime?.[id]
    if (!runtime) return
    const deck = this.decks[id]
    if (this.colorFx === 'none' || this.colorFx === 'filter') {
      runtime.filter.set(deck.filter)
      if (this.colorFx === 'filter') {
        runtime.filter.set(deck.filter)
      }
      runtime.color.set('none', 0.5, this.colorParam)
    } else {
      runtime.filter.set(0.5)
      runtime.color.set(this.colorFx, deck.filter, this.colorParam)
    }
  }

  private applyCrossfader() {
    if (!this.ctx) return
    let pos = this.crossfader
    if (this.hamster) pos = 1 - pos
    let a = 1
    let b = 0
    if (this.curve === 'thru') {
      a = 1
      b = 1
    } else if (this.curve === 'smooth') {
      a = Math.cos((pos * Math.PI) / 2)
      b = Math.sin((pos * Math.PI) / 2)
    } else if (this.curve === 'power') {
      a = Math.pow(1 - pos, 1.75)
      b = Math.pow(pos, 1.75)
    } else {
      const cut = 0.045
      a = pos < 0.5 - cut ? 1 : pos > 0.5 + cut ? 0 : (0.5 + cut - pos) / (2 * cut)
      b = pos > 0.5 + cut ? 1 : pos < 0.5 - cut ? 0 : (pos - (0.5 - cut)) / (2 * cut)
    }
    const now = this.ctx.currentTime
    const tau = this.curve === 'sharp' ? 0.003 : 0.008
    this.runtime.A.xf.gain.setTargetAtTime(a, now, tau)
    this.runtime.B.xf.gain.setTargetAtTime(b, now, tau)
  }

  private applyOutput() {
    if (!this.ctx) return
    const blend = this.cueMaster
    const cueAmt = (1 - blend) * this.cueVolume
    const now = this.ctx.currentTime
    const set = (gain: GainNode, value: number) => gain.gain.setTargetAtTime(value, now, 0.012)
    if (this.outputMode === 'split') {
      set(this.gMasterL, 0)
      set(this.gMasterR, 0)
      set(this.gMonoL, 1)
      set(this.gMonoR, blend)
      set(this.gCueL, 0)
      set(this.gCueR, cueAmt)
      set(this.toDest, 1)
    } else if (this.outputMode === 'multi') {
      set(this.gMasterL, 0)
      set(this.gMasterR, 0)
      set(this.gMonoL, 0)
      set(this.gMonoR, 0)
      set(this.gCueL, 0)
      set(this.gCueR, 0)
      set(this.toDest, 0)
    } else {
      set(this.gMasterL, blend)
      set(this.gMasterR, blend)
      set(this.gMonoL, 0)
      set(this.gMonoR, 0)
      set(this.gCueL, cueAmt)
      set(this.gCueR, cueAmt)
      set(this.toDest, 1)
    }
    for (const dest of ['master', 'cue', 'booth'] as const) {
      const selected = dest === 'master' ? this.masterSource : dest === 'cue' ? this.cueSource : this.boothSource
      for (const source of SOURCES) {
        const gain = this.matrix.get(`${dest}:${source}`)
        if (!gain) continue
        const active = this.outputMode === 'multi' && selected === source ? 1 : 0
        gain.gain.setTargetAtTime(active, now, 0.01)
      }
    }
  }

  private async applySinks() {
    if (this.outputMode !== 'multi') {
      this.masterEl.pause()
      this.cueEl.pause()
      this.boothEl.pause()
      return
    }
    if (!this.sinkSupported) {
      this.outputMode = 'split'
      this.applyOutput()
      this.routingNote = 'Separate device routing is not available on this browser. Split-Cue is on: left is master, right is cue.'
      return
    }
    await this.playBus(this.masterEl, this.masterDevice)
    await this.playBus(this.cueEl, this.cueDevice)
    await this.playBus(this.boothEl, this.boothDevice)
  }

  private async playBus(element: HTMLAudioElement, deviceId: string) {
    const sinkable = element as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }
    try {
      if (deviceId && sinkable.setSinkId) await sinkable.setSinkId(deviceId)
      await element.play()
    } catch {
      this.routingNote = 'The selected output could not be opened. Check the device and try again.'
    }
  }

  private setTempoFromRate(id: DeckId, rate: number) {
    const deck = this.decks[id]
    let pitch = (rate - 1) * 100
    if (Math.abs(pitch) > deck.pitchRange) {
      deck.pitchRange = PITCH_RANGES.find((range) => range >= Math.abs(pitch)) ?? 100
    }
    this.setPitch(id, pitch)
  }

  private updateFxBpm() {
    const playing = (['A', 'B'] as DeckId[]).filter((id) => this.decks[id].playing)
    const source = playing.includes(this.masterDeck) ? this.masterDeck : playing[0] || this.masterDeck
    const bpm = this.decks[source].effectiveBpm || 124
    this.fxUnits?.forEach((fx) => fx.setBpm(bpm))
  }

  private postLoop(id: DeckId) {
    const deck = this.decks[id]
    this.post(id, {
      type: 'loop',
      enabled: deck.loopOn,
      start: Math.floor(deck.loopStart * this.sampleRate),
      end: Math.floor(deck.loopEnd * this.sampleRate),
    })
  }

  private snapBeat(deck: DeckState, time: number) {
    const beat = 60 / Math.max(1, deck.originalBpm)
    const rel = time - deck.gridOffset
    return deck.gridOffset + Math.round(rel / beat) * beat
  }

  private timeToBeat(deck: DeckState) {
    const beat = 60 / Math.max(1, deck.originalBpm)
    const pos = deck.playhead - deck.gridOffset
    const into = ((pos % beat) + beat) % beat
    return ((beat - into) % beat) / Math.max(0.05, deck.tempoRate)
  }

  private audiblePosition() {
    return this.hamster ? 1 - this.crossfader : this.crossfader
  }

  private levelOf(analyser: AnalyserNode) {
    analyser.getFloatTimeDomainData(this.timeData)
    let sum = 0
    for (let i = 0; i < this.timeData.length; i++) sum += this.timeData[i] * this.timeData[i]
    const rms = Math.sqrt(sum / this.timeData.length)
    return clamp((Math.log10(rms + 1e-5) + 2.35) / 2.35, 0, 1)
  }
}

function firstAudible(buffer: AudioBuffer) {
  const threshold = 0.001
  const left = buffer.getChannelData(0)
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left
  const step = Math.max(1, Math.floor(buffer.sampleRate / 200))
  for (let i = 0; i < left.length; i += step) {
    if (Math.abs(left[i]) > threshold || Math.abs(right[i]) > threshold) return i / buffer.sampleRate
  }
  return 0
}

function pickMime() {
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
  return types.find((type) => MediaRecorder.isTypeSupported(type)) || ''
}

export function recordingName(mime: string) {
  const ext = mime.includes('wav') ? 'wav' : mime.includes('mp4') ? 'm4a' : 'webm'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  return `DeckCraft-${stamp}.${ext}`
}
