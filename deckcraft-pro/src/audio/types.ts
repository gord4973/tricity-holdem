export type DeckId = 'A' | 'B'

export type StemId = 'drums' | 'bass' | 'vocals' | 'inst'

export type EqBand = 'low' | 'mid' | 'high'

export type PitchRange = 8 | 16 | 50 | 100

export type CrossCurve = 'smooth' | 'power' | 'sharp' | 'thru'

export type FxType =
  | 'echo'
  | 'reverb'
  | 'flanger'
  | 'phaser'
  | 'bitcrush'
  | 'filter'
  | 'delay'
  | 'pingpong'
  | 'spiral'
  | 'trans'
  | 'pitch'
  | 'roll'
  | 'sliproll'
  | 'vinylbrake'
  | 'helix'

export type FxAssign = 'A' | 'B' | 'master'

export type OutputMode = 'standard' | 'split' | 'multi'

export type BusSource = 'master' | 'A' | 'B' | 'cue' | 'sampler'

export type PadMode = 'cues' | 'roll' | 'sampler' | 'jump' | 'release'

export type ReleaseKind = 'brake-short' | 'brake-long' | 'spin-short' | 'spin-long' | 'echo' | 'build' | 'mute' | 'duck'

export type ColorFxId = 'none' | 'space' | 'dubecho' | 'sweep' | 'noise' | 'crush' | 'filter'

export type SamplerPlay = 'single' | 'continuous'

export type AutomixStyle = 'smooth' | 'bass' | 'filter'

export type TrackSource = 'builtin' | 'local' | 'google-drive' | 'gdrive' | 'onedrive' | 'onedrive-cloud' | 'url'

export type Waveform = {
  low: Float32Array
  mid: Float32Array
  high: Float32Array
  buckets: number
}

export type Analysis = {
  bpm: number
  gridOffset: number
  key: string
  confidence: number
}

export type CueSlots = (number | null)[]

export const STEM_IDS: StemId[] = ['drums', 'bass', 'vocals', 'inst']
export const EQ_BANDS: EqBand[] = ['low', 'mid', 'high']

export const LOOP_CHOICES = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32] as const
export const ODD_LOOP_CHOICES = [0.75, 1.5, 3] as const
export const ROLL_CHOICES = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4] as const
export const JUMP_CHOICES = [-16, -8, -4, -1, 1, 4, 8, 16] as const
export const FX_DIVISIONS = [0.0625, 0.125, 0.25, 0.5, 0.75, 1, 2, 4, 8, 16] as const
export const RELEASE_PADS: { kind: ReleaseKind; label: string }[] = [
  { kind: 'brake-short', label: 'Brake' },
  { kind: 'brake-long', label: 'Brake L' },
  { kind: 'spin-short', label: 'Spin' },
  { kind: 'spin-long', label: 'Spin L' },
  { kind: 'echo', label: 'Echo Out' },
  { kind: 'build', label: 'Build' },
  { kind: 'mute', label: 'Mute' },
  { kind: 'duck', label: 'Duck' },
]

export const PAD_COLORS = [
  '#ff3355',
  '#ff6b35',
  '#ffd23f',
  '#3dff9a',
  '#00e5ff',
  '#4d7cff',
  '#b44dff',
  '#ff2e93',
] as const

export function emptyCues(): CueSlots {
  return [null, null, null, null, null, null, null, null]
}
