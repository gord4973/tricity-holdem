import { analyzeTrackSync } from '../src/audio/analyze'
import { harmonicRelation } from '../src/audio/camelot'
import { SONGS, renderSong, songDuration } from '../src/audio/synth'

function rms(data: Float32Array, start: number, end: number) {
  let sum = 0
  let n = 0
  const a = Math.max(0, start)
  const b = Math.min(data.length, end)
  for (let i = a; i < b; i++) {
    sum += data[i] * data[i]
    n += 1
  }
  return Math.sqrt(sum / Math.max(1, n))
}

function lowEnergy(data: Float32Array, sampleRate: number, start: number, end: number) {
  const a = Math.exp((-2 * Math.PI * 120) / sampleRate)
  let lp = 0
  let sum = 0
  let n = 0
  for (let i = start; i < end; i++) {
    lp += (1 - a) * (data[i] - lp)
    sum += lp * lp
    n += 1
  }
  return Math.sqrt(sum / Math.max(1, n))
}

let failed = 0

for (const song of SONGS) {
  const rendered = await renderSong(song, 22050, false)
  const duration = rendered.left.length / rendered.sampleRate
  const expected = songDuration(song)
  const level = rms(rendered.left, 0, rendered.left.length)
  const analysis = analyzeTrackSync(rendered.left, rendered.right, rendered.sampleRate)
  const bpmError = Math.abs(analysis.bpm - song.bpm)
  const relation = harmonicRelation(analysis.key, song.key)
  const dropStart = Math.floor(rendered.sampleRate * expected * 0.78)
  const breakStart = Math.floor(rendered.sampleRate * expected * 0.6)
  const breakEnd = Math.floor(rendered.sampleRate * expected * 0.72)
  const drop = lowEnergy(rendered.left, rendered.sampleRate, dropStart, rendered.left.length)
  const breakdown = lowEnergy(rendered.left, rendered.sampleRate, breakStart, breakEnd)
  const okBpm = bpmError <= 2
  const okKey = relation === 'perfect' || relation === 'mood'
  const okLevel = level > 0.08 && level < 0.7
  const okShape = song.style === 'hiphop' ? drop > 0.01 : drop > breakdown * 1.15
  const okDuration = Math.abs(duration - expected) < 0.05
  const status = okBpm && okKey && okLevel && okShape && okDuration ? 'OK' : 'FAIL'
  if (status === 'FAIL') failed += 1
  console.log(
    `${status} ${song.title} composed ${song.bpm} ${song.key} detected ${analysis.bpm.toFixed(2)} ${analysis.key} ` +
      `rel ${relation} rms ${level.toFixed(3)} drop ${drop.toFixed(3)} break ${breakdown.toFixed(3)} ` +
      `dur ${duration.toFixed(2)}/${expected.toFixed(2)} conf ${analysis.confidence.toFixed(2)}`,
  )
}

if (failed) {
  console.error(`${failed} song checks failed`)
  process.exit(1)
}
console.log('All demo tracks passed.')
