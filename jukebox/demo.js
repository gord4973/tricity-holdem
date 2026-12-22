'use strict';
// Built-in demo catalog so the ZenPoint UI can be exercised before Drive tracks appear.
const fs = require('fs'), path = require('path');
const { encodeWav } = require('./wav');

const SR = 22050;
const OUT = path.join(__dirname, '..', 'data', 'jukebox-demo');

const ALBUMS = [
  { id: 'amber-nights', artist: 'The Amber Lights', album: 'Amber Nights', year: 1978, genre: 'Rock', hue: 28, tracks: ['Neon Boulevard', 'Last Call Waltz', 'Copper Sky'] },
  { id: 'velvet-room', artist: 'Lila Monroe', album: 'Velvet Room', year: 1964, genre: 'Jazz', hue: 340, tracks: ['Blue Hour', 'Satin Microphone', 'After Midnight'] },
  { id: 'highway-gold', artist: 'Westline', album: 'Highway Gold', year: 1994, genre: 'Country', hue: 42, tracks: ['Dust and Diesel', 'County Line', 'Porch Light'] },
  { id: 'club-circuit', artist: 'Nova Circuit', album: 'Club Circuit', year: 2007, genre: 'Dance', hue: 190, tracks: ['Strobe Heart', 'Floor Control', 'Afterhours Pulse'] },
  { id: 'soul-kitchen', artist: 'Marlow Reed', album: 'Soul Kitchen', year: 1971, genre: 'Soul', hue: 18, tracks: ['Sunday Gravy', 'Hold the Line', 'Warm Vinyl'] },
  { id: 'northern-pines', artist: 'Cedar & Pine', album: 'Northern Pines', year: 2016, genre: 'Folk', hue: 120, tracks: ['Campfire Radio', 'Lake Road', 'First Snow'] },
  { id: 'chrome-hearts', artist: 'Chrome Hearts', album: 'Chrome Hearts', year: 1985, genre: 'Rock', hue: 8, tracks: ['Ignition', 'Night Shift', 'Redline'] },
  { id: 'harbour-lights', artist: 'The Harbour Kings', album: 'Harbour Lights', year: 1959, genre: 'Pop', hue: 210, tracks: ['Boardwalk', 'Paper Moon Radio', 'Tide In'] },
  { id: 'midnight-metro', artist: 'Metro Vale', album: 'Midnight Metro', year: 2012, genre: 'Electronic', hue: 270, tracks: ['Platform 9', 'Glass Towers', 'Last Train'] },
  { id: 'rio-sunset', artist: 'Casa del Sol', album: 'Rio Sunset', year: 2001, genre: 'Latin', hue: 32, tracks: ['Calle Luna', 'Samba Club', 'Ocean Drive'] },
  { id: 'queen-city', artist: 'Queen City Revue', album: 'Queen City', year: 1989, genre: 'R&B', hue: 300, tracks: ['Uptown Glow', 'Slow Jam 89', 'Encore'] },
  { id: 'prairie-wind', artist: 'Hank Calder', album: 'Prairie Wind', year: 1976, genre: 'Country', hue: 50, tracks: ['Fence Line', 'Dust Devil', 'Homecoming'] },
  { id: 'silver-screen', artist: 'The Marquees', album: 'Silver Screen', year: 1954, genre: 'Soundtrack', hue: 48, tracks: ['Opening Titles', 'Love Theme', 'End Credits'] },
  { id: 'static-bloom', artist: 'Ivy Static', album: 'Static Bloom', year: 2022, genre: 'Indie', hue: 160, tracks: ['Apartment FM', 'Polaroid', 'Soft Crash'] },
  { id: 'brass-parade', artist: 'Canal Street Brass', album: 'Brass Parade', year: 1998, genre: 'Jazz', hue: 36, tracks: ['Second Line', 'Riverboat', 'Parade Rest'] },
  { id: 'ice-hotel', artist: 'Northline', album: 'Ice Hotel', year: 2019, genre: 'Electronic', hue: 200, tracks: ['Frostbite', 'Aurora Lobby', 'Checkout'] },
  { id: 'garage-saints', artist: 'Garage Saints', album: 'Saints Alive', year: 2004, genre: 'Rock', hue: 0, tracks: ['Kick Drum Gospel', 'Alley Amp', 'Last Set'] },
  { id: 'gold-standard', artist: 'Frank Sinatra Tribute', album: 'Gold Standard', year: 1966, genre: 'Vocal', hue: 44, tracks: ['City Lights', 'One More for the Road', 'Closing Time'] },
];

function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

function renderTrack(seed, seconds) {
  const n = Math.ceil(seconds * SR);
  const out = new Float32Array(n);
  const root = 48 + (seed % 12);
  const bpm = 88 + (seed % 40);
  const beat = 60 / bpm;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const b = Math.floor(t / beat);
    const local = t - b * beat;
    const chord = [root, root + 4, root + 7];
    let s = 0;
    for (const m of chord) s += Math.sin(2 * Math.PI * midiHz(m) * t) * 0.08;
    s += Math.sin(2 * Math.PI * midiHz(root - 12) * t) * 0.16;
    const kick = b % 2 === 0 ? Math.sin(2 * Math.PI * (90 - local * 240) * local) * Math.exp(-local * 16) * 0.55 : 0;
    const hat = (Math.sin(i * 12.9898 + seed) * 43758.5453 % 1) * Math.exp(-local * 40) * 0.04;
    const fade = Math.min(1, t / 0.08, (seconds - t) / 0.25);
    out[i] = (s + kick + hat) * fade;
  }
  return out;
}

function coverSvg(album) {
  const h = album.hue;
  const title = String(album.album).slice(0, 22);
  const artist = String(album.artist).slice(0, 24);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${h},78%,42%)"/>
      <stop offset="1" stop-color="hsl(${(h + 40) % 360},70%,18%)"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#g)"/>
  <circle cx="256" cy="230" r="118" fill="none" stroke="rgba(255,220,140,.55)" stroke-width="10"/>
  <circle cx="256" cy="230" r="28" fill="#1a0c04"/>
  <text x="256" y="400" text-anchor="middle" fill="#fff6d8" font-family="Georgia,serif" font-size="34">${escapeXml(title)}</text>
  <text x="256" y="440" text-anchor="middle" fill="#ffd27a" font-family="Arial,sans-serif" font-size="20">${escapeXml(artist)}</text>
  <text x="256" y="478" text-anchor="middle" fill="#ffe9b0" font-family="Arial,sans-serif" font-size="16">${album.year} · DEMO</text>
</svg>`;
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function ensureDemo() {
  fs.mkdirSync(OUT, { recursive: true });
  const albums = [];
  const tracks = [];
  ALBUMS.forEach((album, ai) => {
    const coverFile = path.join(OUT, album.id + '.svg');
    if (!fs.existsSync(coverFile)) fs.writeFileSync(coverFile, coverSvg(album));
    const albumTracks = [];
    album.tracks.forEach((title, ti) => {
      const id = album.id + '-' + (ti + 1);
      const wav = path.join(OUT, id + '.wav');
      const seconds = 12 + ((ai + ti) % 5);
      if (!fs.existsSync(wav) || fs.statSync(wav).size < 1000) {
        fs.writeFileSync(wav, encodeWav(renderTrack(ai * 7 + ti * 3, seconds), SR));
      }
      const track = {
        id,
        title,
        artist: album.artist,
        album: album.album,
        albumId: album.id,
        track: ti + 1,
        year: album.year,
        genre: album.genre,
        duration: seconds,
        source: 'demo',
        url: '/api/jukebox/demo/' + id + '.wav',
        cover: '/api/jukebox/demo-cover/' + album.id + '.svg',
      };
      tracks.push(track);
      albumTracks.push(track);
    });
    albums.push({
      id: album.id,
      title: album.album,
      artist: album.artist,
      year: album.year,
      genre: album.genre,
      cover: '/api/jukebox/demo-cover/' + album.id + '.svg',
      trackCount: albumTracks.length,
      tracks: albumTracks.map(t => t.id),
    });
  });
  return { albums, tracks };
}

function demoFile(name) {
  const base = path.basename(String(name || ''));
  if (!/^[\w.-]+$/.test(base)) return null;
  const p = path.join(OUT, base);
  return fs.existsSync(p) ? p : null;
}

module.exports = { ensureDemo, demoFile, ALBUMS, OUT };
