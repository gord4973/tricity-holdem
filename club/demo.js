'use strict';
// Synthesize ready-to-play Karaokee demo songs: separate instrumental, guide vocal and backing vocal stems + LRC.
const fs = require('fs'), path = require('path');
const { encodeWavAsync } = require('./wav');

const SR = 22050;
const OUT = process.env.CLUB_DEMO_DIR || path.join(__dirname, '..', 'data', 'club-demo');
const pending = new Map();

const SONGS = [
  { id: 'neon-nights', title: 'Neon Nights', artist: 'Karaokee Demo', key: 'C', bpm: 112, bars: 16, duet: false,
    chords: ['C', 'G', 'Am', 'F'],
    melody: [60, 64, 67, 64, 65, 64, 62, 60, 62, 64, 65, 67, 69, 67, 64, 62],
    lines: ['Neon lights are calling out tonight', 'Gold and violet burning bright', 'Step into the rhythm, feel the sound', 'Karaokee is spinning round', 'Hold the note and let it fly', 'Every singer owns the night', 'Guide me in or let me lead', 'This is all the room we need'] },
  { id: 'midnight-velvet', title: 'Midnight Velvet', artist: 'Karaokee Demo', key: 'Am', bpm: 76, bars: 16, duet: false,
    chords: ['Am', 'F', 'C', 'G'],
    melody: [69, 67, 65, 64, 65, 67, 69, 72, 71, 69, 67, 65, 64, 62, 60, 64],
    lines: ['Midnight velvet on the floor', 'One more song, then one song more', 'Softly now, the band is low', 'Let the guide light where we go', 'If the key is sitting high', 'Drop it down and you can fly', 'Save my key for when I sing', 'Karaokee remembers everything'] },
  { id: 'twin-spotlights', title: 'Twin Spotlights', artist: 'Karaokee Demo', key: 'G', bpm: 100, bars: 16, duet: true,
    chords: ['G', 'D', 'Em', 'C'],
    melody: [67, 71, 74, 71, 69, 67, 66, 67, 69, 71, 72, 74, 72, 71, 69, 67],
    harmony: [62, 67, 71, 67, 66, 62, 62, 62, 66, 67, 69, 71, 69, 67, 66, 62],
    lines: ['Two spotlights across the room', 'You take the gold, I take the blue', 'Call and answer, line by line', 'Your part first, the next is mine', 'Hold the harmony, stay close', 'Duet tonight, we need us both', 'When the chorus hits the air', 'Sing it loud, the stage is there'] },
  { id: 'gold-room-groove', title: 'Gold Room Groove', artist: 'Karaokee Demo', key: 'F', bpm: 108, bars: 16, duet: false,
    chords: ['F', 'Bb', 'C', 'F'],
    melody: [65, 65, 69, 72, 70, 69, 67, 65, 67, 69, 70, 72, 74, 72, 70, 69],
    lines: ['Gold room groove and a velvet rope', 'Bass drum knocking, hearts have hope', 'Clap on two and four tonight', 'Everybody feels alright', 'Turn the guide down if you know', 'Bring it back to steal the show', 'Rescue when the line is new', 'Then you sing it, just you'] },
  { id: 'after-hours', title: 'After Hours', artist: 'Karaokee Demo', key: 'D', bpm: 96, bars: 16, duet: false,
    chords: ['D', 'A', 'Bm', 'G'],
    melody: [62, 66, 69, 66, 67, 69, 71, 69, 67, 66, 64, 62, 64, 66, 67, 69],
    lines: ['After hours the floor is clear', 'Just the friends we wanted here', 'Easy songs and easy keys', 'Sing along with family', 'Next up banner tells you who', 'Fair rotation, me and you', 'When the last song fades away', 'We will sing another day'] },
];

const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11, Am: 9, Em: 4, Bm: 11 };
const CHORD = {
  C: [60, 64, 67], G: [55, 59, 62], Am: [57, 60, 64], F: [53, 57, 60],
  Bb: [58, 62, 65], D: [62, 66, 69], Em: [64, 67, 71], A: [57, 61, 64],
  Bm: [59, 62, 66],
};

function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function env(t, a, d, s, r, dur) {
  if (t < 0 || t > dur) return 0;
  if (t < a) return t / a;
  if (t < a + d) return 1 - (1 - s) * ((t - a) / d);
  if (t < dur - r) return s;
  return s * Math.max(0, (dur - t) / r);
}

function yieldTick() {
  return new Promise(resolve => setImmediate(resolve));
}

function songDuration(song) {
  return song.bars * 4 * (60 / song.bpm);
}

async function renderSongAsync(song) {
  const beat = 60 / song.bpm, beats = song.bars * 4, dur = beats * beat, n = Math.ceil(dur * SR) + SR;
  const inst = new Float32Array(n), guide = new Float32Array(n), back = new Float32Array(n);
  const add = (buf, i, v) => { if (i >= 0 && i < n) buf[i] += v; };
  let slice = Date.now();
  const maybeYield = async () => {
    if (Date.now() - slice >= 16) {
      await yieldTick();
      slice = Date.now();
    }
  };

  for (let b = 0; b < beats; b++) {
    const t0 = b * beat, chord = CHORD[song.chords[Math.floor(b / 4) % song.chords.length]];
    // drums
    const kick = b % 2 === 0, snare = b % 2 === 1;
    for (let i = 0; i < SR * 0.18; i++) {
      const t = i / SR, idx = Math.floor((t0 + t) * SR);
      if (kick) add(inst, idx, Math.sin(2 * Math.PI * (90 - t * 280) * t) * Math.exp(-t * 18) * 0.7);
      if (snare) add(inst, idx, (Math.random() * 2 - 1) * Math.exp(-t * 22) * 0.28);
      if (b % 1 === 0) add(inst, idx, (Math.random() * 2 - 1) * Math.exp(-t * 40) * (b % 2 ? 0.08 : 0.05));
    }
    // bass
    const bassM = chord[0] - 24;
    for (let i = 0; i < beat * SR; i++) {
      const t = i / SR, idx = Math.floor((t0 + t) * SR), e = env(t, 0.01, 0.08, 0.7, 0.08, beat);
      add(inst, idx, Math.sin(2 * Math.PI * midiHz(bassM) * t) * e * 0.28);
    }
    // pad chord
    for (const m of chord) for (let i = 0; i < beat * SR; i++) {
      const t = i / SR, idx = Math.floor((t0 + t) * SR), e = env(t, 0.04, 0.1, 0.55, 0.12, beat);
      add(inst, idx, Math.sin(2 * Math.PI * midiHz(m) * t) * e * 0.07);
      add(inst, idx, Math.sin(2 * Math.PI * midiHz(m) * 2 * t) * e * 0.015);
    }
    await maybeYield();
  }

  const noteDur = beat; // one melody note per beat, cycling
  const melody = song.melody, harm = song.harmony || song.melody.map(m => m - 3);
  for (let b = 0; b < beats; b++) {
    const t0 = b * beat;
    const gm = melody[b % melody.length], bm = harm[b % harm.length];
    // leave a breath every 4th bar's last beat
    const sing = (b % 16) !== 15;
    if (!sing) {
      await maybeYield();
      continue;
    }
    for (let i = 0; i < noteDur * SR * 0.92; i++) {
      const t = i / SR, idx = Math.floor((t0 + t) * SR), e = env(t, 0.03, 0.08, 0.75, 0.1, noteDur * 0.92);
      const vib = 1 + 0.006 * Math.sin(2 * Math.PI * 5.2 * t);
      // guide: brighter "lead" with a light formant-ish 2nd harmonic
      const gf = midiHz(gm) * vib;
      add(guide, idx, (Math.sin(2 * Math.PI * gf * t) * 0.55 + Math.sin(2 * Math.PI * gf * 2 * t) * 0.12 + Math.sin(2 * Math.PI * gf * 3 * t) * 0.04) * e * 0.42);
      // backing: duet answers on odd bars, otherwise a soft third
      const backOn = song.duet ? (Math.floor(b / 4) % 2 === 1) : true;
      if (backOn) {
        const bf = midiHz(bm) * vib;
        add(back, idx, (Math.sin(2 * Math.PI * bf * t) * 0.5 + Math.sin(2 * Math.PI * bf * 2 * t) * 0.08) * e * (song.duet ? 0.4 : 0.22));
      }
    }
    await maybeYield();
  }

  // gentle master normalize
  const norm = async buf => {
    let p = 0.0001;
    for (let i = 0; i < buf.length; i++) {
      p = Math.max(p, Math.abs(buf[i]));
      if ((i & 8191) === 8191) await maybeYield();
    }
    const g = 0.89 / p;
    for (let i = 0; i < buf.length; i++) {
      buf[i] *= g;
      if ((i & 8191) === 8191) await maybeYield();
    }
  };
  await norm(inst); await norm(guide); await norm(back);

  const lineDur = dur / song.lines.length;
  const lrc = song.lines.map((line, i) => {
    const t = i * lineDur, m = Math.floor(t / 60), s = t - m * 60;
    return `[${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}]${line}`;
  }).join('\n') + '\n';

  return { inst, guide, back, lrc, duration: dur, key: song.key, bpm: song.bpm };
}

function catalogMeta() {
  return SONGS.map(song => ({
    id: song.id,
    title: song.title,
    artist: song.artist,
    key: song.key,
    bpm: song.bpm,
    duration: songDuration(song),
    duet: song.duet,
    stems: true,
    source: 'demo',
    instrumental: `/club/demo/${song.id}/instrumental.wav`,
    guide: `/club/demo/${song.id}/guide.wav`,
    backing: `/club/demo/${song.id}/backing.wav`,
    lrc: `/club/demo/${song.id}/lyrics.lrc`,
  }));
}

function ensureDemo() {
  return catalogMeta();
}

async function writeAtomic(file, data) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  await fs.promises.writeFile(tmp, data);
  await fs.promises.rename(tmp, file);
}

async function fileReady(file, minSize) {
  try {
    const st = await fs.promises.stat(file);
    return st.size >= (minSize || 1);
  } catch (e) {
    return false;
  }
}

async function ensureSong(songId) {
  const song = SONGS.find(s => s.id === songId);
  if (!song) return null;
  const dir = path.join(OUT, song.id);
  const ready = await fileReady(path.join(dir, 'guide.wav'), 1000)
    && await fileReady(path.join(dir, 'instrumental.wav'), 1000)
    && await fileReady(path.join(dir, 'backing.wav'), 1000)
    && await fileReady(path.join(dir, 'lyrics.lrc'), 8);
  if (ready) return dir;
  if (pending.has(songId)) return pending.get(songId);
  const job = (async () => {
    const r = await renderSongAsync(song);
    await writeAtomic(path.join(dir, 'instrumental.wav'), await encodeWavAsync(r.inst, SR));
    await writeAtomic(path.join(dir, 'guide.wav'), await encodeWavAsync(r.guide, SR));
    await writeAtomic(path.join(dir, 'backing.wav'), await encodeWavAsync(r.back, SR));
    await writeAtomic(path.join(dir, 'lyrics.lrc'), r.lrc);
    await writeAtomic(path.join(dir, 'meta.json'), JSON.stringify({
      id: song.id, title: song.title, artist: song.artist, key: song.key, bpm: song.bpm,
      duration: r.duration, duet: song.duet, stems: true, source: 'demo',
    }));
    return dir;
  })();
  pending.set(songId, job);
  try { return await job; }
  finally { pending.delete(songId); }
}

async function ensureFiller() {
  const filler = path.join(OUT, 'filler.wav');
  if (await fileReady(filler, 1000)) return filler;
  if (pending.has('filler')) return pending.get('filler');
  const job = (async () => {
    const n = SR * 8, buf = new Float32Array(n);
    let slice = Date.now();
    for (let i = 0; i < n; i++) {
      const t = i / SR, beat = t * 2;
      const kick = Math.sin(2 * Math.PI * 70 * t) * Math.exp(-((beat % 1) * 8)) * ((Math.floor(beat) % 2 === 0) ? 0.5 : 0);
      const hat = (Math.random() * 2 - 1) * 0.04 * Math.exp(-((beat * 2) % 1) * 20);
      const pad = Math.sin(2 * Math.PI * 196 * t) * 0.05 + Math.sin(2 * Math.PI * 246.9 * t) * 0.04;
      buf[i] = kick + hat + pad;
      if ((i & 4095) === 4095 && Date.now() - slice >= 16) {
        await yieldTick();
        slice = Date.now();
      }
    }
    await writeAtomic(filler, await encodeWavAsync(buf, SR));
    return filler;
  })();
  pending.set('filler', job);
  try { return await job; }
  finally { pending.delete('filler'); }
}

async function ensureDemoFile(song, file) {
  if (song === 'filler' && file === 'filler.wav') return ensureFiller();
  if (!/^[\w-]+$/.test(song) || !/^(instrumental|guide|backing)\.wav$|^lyrics\.lrc$|^meta\.json$/.test(file)) return null;
  if (!SONGS.some(s => s.id === song)) return null;
  await ensureSong(song);
  const p = path.join(OUT, song, file);
  return (await fileReady(p, 1)) ? p : null;
}

function demoFile(song, file) {
  if (!/^[\w-]+$/.test(song) || !/^(instrumental|guide|backing)\.wav$|^lyrics\.lrc$|^meta\.json$/.test(file)) return null;
  const p = path.join(OUT, song, file);
  return fs.existsSync(p) ? p : null;
}

function fillerPath() {
  return path.join(OUT, 'filler.wav');
}

module.exports = { ensureDemo, ensureDemoFile, ensureFiller, demoFile, SONGS, OUT, fillerPath };
